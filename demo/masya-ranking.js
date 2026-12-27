'use strict';

(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const api = (globalThis.MASYA_API_URL || (local ? 'http://127.0.0.1:8787' : '')).replace(/\/$/, '');
  const batchSize = 512;
  const maxPending = 40_000;
  const offlineMessage = 'Нет соединения.';
  const startGrace = 2000;

  function readDraft(raw) {
    const draft = raw?.rankingDraft;
    return draft && Array.isArray(draft.events) && Number.isFinite(draft.clientTime) ? draft : null;
  }

  function record(ranking, now, type, ...data) {
    if (!ranking) return;
    if (ranking.events.length >= maxPending) {
      ranking.overflow = true;
      return;
    }
    const at = Math.max(ranking.lastEvent, ranking.serverTime + Math.max(0, now - ranking.clientTime));
    ranking.events.push([at, type, ...data]);
    ranking.lastEvent = at;
    ranking.lastLocal = now;
  }

  class ApiError extends Error {
    constructor(status, code, detail) {
      super(code);
      this.status = status;
      this.detail = detail;
    }
  }

  async function request(path, { method = 'GET', token, data, keepalive = false } = {}) {
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(api + '/api/' + path, {
      method, headers, body: data ? JSON.stringify(data) : undefined, keepalive, cache: 'no-store',
      signal: keepalive ? undefined : AbortSignal.timeout(10_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, result.error, result.message);
    return result;
  }

  const messages = {
    nickname: 'Нужен ник из 2–24 символов. Допустимы кириллица, латиница, цифры, пробел, дефис и подчёркивание.',
    nickname_reserved: 'Выбери другой ник.',
    nickname_report_invalid: 'Не удалось отправить жалобу.',
    nickname_report_stale: 'Этот ник уже изменился или скрыт.',
    nickname_report_limit: 'На сегодня лимит жалоб исчерпан.',
    token: 'Не удалось открыть профиль.',
    blocked: 'Профиль заблокирован.',
    version: 'Не удалось обновить результат.',
    unverified: 'Результат не подтверждён.',
    rate_limit: 'Попробуй через несколько секунд.',
    prejoin: 'Не удалось подтвердить действия до регистрации. Мурчики остались в игре.',
    prejoin_claimed: 'Действия до регистрации уже привязаны к профилю.',
  };
  const errorText = error => error.detail || messages[error.message] || 'Рейтинг недоступен.';
  const format = new Intl.NumberFormat('ru-RU');

  function mount({ transaction, readRanking, readPending, canSave }) {
    const dialog = document.querySelector('#wx-ranking');
    const trigger = document.querySelector('#wx-ranking-open');
    const find = id => dialog.querySelector('#wx-ranking-' + id);
    const status = find('status');
    const syncStatus = find('sync-status');
    const table = find('table');
    const list = table.tBodies[0];
    const own = find('own');
    const form = find('form');
    const input = find('nickname');
    const submit = find('submit');
    const formStatus = find('form-status');
    const reportHead = find('report-head');
    const reportStatus = find('report-status');
    const nicknameReview = find('nickname-review');
    const retry = find('retry');
    const reports = new Set();
    let refreshTask;
    let timer;
    let syncWarning = '';
    let skipHistory = false;
    let preparing;

    function identity(ranking = readRanking()) {
      if (!ranking) input.value = '';
      if (ranking && input !== document.activeElement && !form.matches(':focus-within')) input.value = ranking.nickname;
      submit.textContent = ranking ? 'Сменить ник' : skipHistory ? 'Участвовать без переноса' : 'Участвовать';
    }

    function prepare() {
      if (preparing) return preparing;
      if (!api || !navigator.onLine || !navigator.locks || !canSave() || readRanking() || readPending()?.ticket) return;
      preparing = navigator.locks.request('masya-ranking-ticket', async () => {
        const sentAt = await transaction((state, _, now) => {
          if (state.ranking || state.rankingDraft?.ticket) return null;
          state.rankingDraft ??= { events: [], serverTime: 0, clientTime: now, lastEvent: 0, lastLocal: now };
          return now;
        }, { background: true });
        if (sentAt === null) return;
        const { ticket, serverTime } = await request('prejoin', { method: 'POST' });
        if (typeof ticket !== 'string' || !Number.isSafeInteger(serverTime)) return;
        await transaction(state => {
          const draft = state.rankingDraft;
          if (state.ranking || !draft || draft.ticket) return;
          const firstClock = draft.clientTime;
          draft.events = draft.events.filter(event => firstClock + event[0] >= sentAt - startGrace)
            .map(([at, ...event]) => [serverTime + Math.max(0, firstClock + at - sentAt), ...event]);
          draft.ticket = ticket;
          draft.claimKey = Array.from(crypto.getRandomValues(new Uint8Array(32)),
            byte => byte.toString(16).padStart(2, '0')).join('');
          draft.serverTime = serverTime;
          draft.clientTime = sentAt;
          draft.lastEvent = draft.events.at(-1)?.[0] ?? serverTime;
        }, { background: true });
      }).catch(() => {
        // Local play continues while the API is unavailable.
      }).finally(() => { preparing = null; });
      return preparing;
    }

    async function sync({ keepalive = false } = {}) {
      if (!api || !navigator.onLine || !readRanking() || !navigator.locks || !canSave()) return;
      return navigator.locks.request('masya-ranking-sync', { ifAvailable: keepalive }, async lock => {
        if (!lock) return;
        const batch = await transaction((state, settle, now) => {
          const ranking = state.ranking;
          if (!ranking) return null;
          if (settle(now) > 0 && now - ranking.lastLocal >= 1000) record(ranking, now, 'p');
          return {
            token: ranking.token,
            base: ranking.version,
            events: ranking.events.slice(0, batchSize),
          };
        }, { background: true });
        if (!batch?.events.length) return;
        const { version, limited } = await request('progress/sync', {
          method: 'POST', token: batch.token, data: { base: batch.base, events: batch.events }, keepalive,
        });
        if (!Number.isSafeInteger(version) || version <= batch.base) throw new ApiError(409, 'version');
        const pending = await transaction(state => {
          const ranking = state.ranking;
          if (ranking?.token !== batch.token || version <= ranking.version) return 0;
          const count = version - ranking.version;
          if (count > ranking.events.length) throw new ApiError(409, 'version');
          ranking.events.splice(0, count);
          ranking.version = version;
          return ranking.events.length;
        }, { background: true });
        syncWarning = limited ? 'Часть быстрых действий не засчитана.' : '';
        if (pending && !keepalive) scheduleSync(2500);
      }).catch(error => {
        if (!keepalive && error.status === 429) scheduleSync(5000);
        throw error;
      });
    }

    function showSyncError(error) {
      syncWarning = errorText(error);
      syncStatus.textContent = syncWarning;
      retry.hidden = false;
    }

    function scheduleSync(delay) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (dialog.open) {
          refresh();
        } else {
          sync().then(() => { syncStatus.textContent = syncWarning; }).catch(showSyncError);
        }
      }, delay);
    }

    function reportButton(entry, profile) {
      const button = document.createElement('button');
      const key = entry.id + ':' + entry.nicknameRevision;
      button.type = 'button';
      button.className = 'wx-ranking-button wx-ranking-report';
      button.textContent = reports.has(key) ? '✓' : '⚑';
      button.disabled = reports.has(key);
      button.setAttribute('aria-label', 'Пожаловаться на ник ' + entry.nickname);
      button.title = 'Пожаловаться на ник';
      button.addEventListener('click', async () => {
        reports.add(key);
        button.disabled = true;
        try {
          await request('nickname-reports', {
            method: 'POST', token: profile.token,
            data: { playerId: entry.id, revision: entry.nicknameRevision },
          });
          button.textContent = '✓';
          reportStatus.textContent = 'Жалоба отправлена.';
        } catch (error) {
          reports.delete(key);
          button.disabled = false;
          reportStatus.textContent = errorText(error);
        }
      });
      return button;
    }

    function render(data, me, profile) {
      const rows = document.createDocumentFragment();
      const canReport = !!(me && profile);
      reportHead.hidden = !canReport;
      for (const entry of data.players) {
        const row = document.createElement('tr');
        if (entry.place <= 3) row.classList.add('wx-ranking-medal-' + entry.place);
        if (entry.id === me?.id) row.classList.add('wx-ranking-self');
        for (const text of [entry.place, entry.nickname, format.format(entry.balance)]) {
          const cell = row.insertCell();
          cell.textContent = text;
        }
        if (canReport) {
          const actions = row.insertCell();
          if (entry.id !== me.id && Number.isSafeInteger(entry.nicknameRevision)) actions.append(reportButton(entry, profile));
        }
        rows.append(row);
      }
      list.replaceChildren(rows);
      table.hidden = !data.players.length;
      status.textContent = data.players.length ? '' : 'Пока нет участников.';
      own.hidden = !me;
      nicknameReview.textContent = me?.nicknameNeedsChange ? 'Смени ник, чтобы снова появиться в рейтинге.' : '';
      own.textContent = me ? (
        (me.place === null ? 'Место скрыто' : 'Твоё место: ' + format.format(me.place)) +
        ' · Мурчики: ' + format.format(me.balance)
      ) : '';
    }

    function refresh() {
      if (refreshTask) return refreshTask;
      if (!api) {
        status.textContent = 'Рейтинг недоступен.';
        form.hidden = true;
        return;
      }
      if (!navigator.onLine) {
        identity();
        syncStatus.textContent = offlineMessage;
        if (table.hidden) status.textContent = '';
        retry.hidden = false;
        return;
      }
      retry.hidden = true;
      if (table.hidden) status.textContent = 'Загружаем рейтинг…';
      refreshTask = (async () => {
        identity();
        let problem = '';
        try {
          await sync();
        } catch (error) {
          problem = errorText(error);
        }
        const profile = readRanking();
        const [publicResult, ownResult] = await Promise.allSettled([
          request('leaderboard'),
          profile ? request('leaderboard/me', { token: profile.token }) : null,
        ]);
        if (publicResult.status === 'rejected') throw publicResult.reason;
        const me = ownResult.status === 'fulfilled' ? ownResult.value : null;
        if (me && profile && me.nickname !== profile.nickname) {
          await transaction(state => {
            const current = state.ranking;
            if (current?.token === profile.token && current.nickname === profile.nickname) current.nickname = me.nickname;
          }, { background: true });
          identity();
        }
        render(publicResult.value, me, profile);
        if (ownResult.status === 'rejected') problem ||= errorText(ownResult.reason);
        const latest = readRanking();
        if (!problem && latest?.overflow) problem = 'Часть прогресса не попала в рейтинг.';
        const importing = latest && latest.version < latest.prejoinThrough;
        syncStatus.textContent = problem || syncWarning || (importing ? 'Переносим мурчики…' : '');
        retry.hidden = !problem;
      })().catch(error => {
        status.textContent = errorText(error);
        retry.hidden = false;
      }).finally(() => { refreshTask = null; });
      return refreshTask;
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!navigator.locks || !canSave()) {
        formStatus.textContent = 'В этом браузере участие недоступно.';
        return;
      }
      submit.disabled = true;
      formStatus.textContent = 'Сохраняем…';
      const name = input.value;
      try {
        await navigator.locks.request('masya-ranking-profile', async () => {
          const current = readRanking();
          if (!current && !skipHistory) await prepare();
          const history = !current && !skipHistory && readPending()?.ticket
            ? await transaction((state, settle, now) => {
              const draft = state.rankingDraft;
              if (!draft?.ticket) return;
              settle(now);
              if (draft.events.length && now > draft.lastLocal) record(draft, now, 'p');
              return { ticket: draft.ticket, claimKey: draft.claimKey, events: draft.events.slice(0, batchSize) };
            }, { background: true })
            : undefined;
          const result = await request(current ? 'players/me' : 'players', {
            method: current ? 'PATCH' : 'POST',
            token: current?.token,
            data: { nickname: name, history },
          });
          await transaction((state, settle, now) => {
            settle(now);
            if (!state.ranking) {
              const accepted = state.rankingDraft;
              state.ranking = {
                id: result.id, token: result.token, serverTime: result.serverTime, clientTime: now,
                lastEvent: result.serverTime, lastLocal: now, version: 0, events: [],
              };
              if (history && accepted?.ticket === history.ticket) {
                Object.assign(state.ranking, {
                  serverTime: accepted.serverTime, clientTime: accepted.clientTime,
                  lastEvent: accepted.lastEvent, lastLocal: accepted.lastLocal,
                  version: result.version, events: accepted.events.slice(result.version),
                  prejoinThrough: accepted.events.length,
                  overflow: accepted.overflow,
                });
              }
              state.rankingDraft = null;
            }
            state.ranking.nickname = result.nickname;
          });
          if (!canSave()) throw new ApiError(507, 'storage');
          input.value = result.nickname;
          skipHistory = false;
        });
        formStatus.textContent = 'Ник сохранён.';
        if (refreshTask) await refreshTask;
        await refresh();
      } catch (error) {
        if (error.message === 'prejoin' || error.message === 'prejoin_claimed') {
          skipHistory = true;
          identity();
        }
        formStatus.textContent = error.message === 'storage' ? 'Не удалось сохранить профиль.' : errorText(error);
      } finally {
        submit.disabled = false;
      }
    });

    trigger.addEventListener('click', () => {
      dialog.showModal();
      refresh();
    });
    find('close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }));
    retry.addEventListener('click', refresh);
    addEventListener('online', async () => {
      prepare();
      if (!dialog.open) {
        scheduleSync(0);
        return;
      }
      if (refreshTask) await refreshTask;
      refresh();
    });
    addEventListener('offline', () => {
      if (dialog.open) {
        syncStatus.textContent = offlineMessage;
        retry.hidden = false;
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) sync({ keepalive: true }).catch(() => {});
      else if (dialog.open) refresh();
    });
    addEventListener('pagehide', () => { sync({ keepalive: true }).catch(() => {}); });
    setInterval(() => {
      if (!document.hidden && document.hasFocus()) {
        prepare();
        scheduleSync(0);
      }
    }, 30_000);
    setInterval(() => {
      if (dialog.open && !document.hidden) refresh();
    }, 45_000);

    prepare();
    return { purchase: () => scheduleSync(3200) };
  }

  globalThis.MasyaRanking = Object.freeze({ record, readDraft, mount });
})();
