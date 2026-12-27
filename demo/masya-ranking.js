'use strict';

(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const api = (globalThis.MASYA_API_URL || (local ? 'http://127.0.0.1:8787' : '')).replace(/\/$/, '');
  const batchSize = 512;
  const maxPending = 40_000;
  const offlineMessage = 'Нет соединения.';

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
  };
  const errorText = error => error.detail || messages[error.message] || 'Рейтинг недоступен.';
  const format = new Intl.NumberFormat('ru-RU');

  function mount({ transaction, readRanking, canSave }) {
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

    function identity(ranking = readRanking()) {
      if (!ranking) input.value = '';
      if (ranking && input !== document.activeElement && !form.matches(':focus-within')) input.value = ranking.nickname;
      submit.textContent = ranking ? 'Сменить ник' : 'Участвовать';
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
        if (!problem && profile?.overflow) problem = 'Часть прогресса не попала в рейтинг.';
        syncStatus.textContent = problem || syncWarning;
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
          const result = await request(current ? 'players/me' : 'players', {
            method: current ? 'PATCH' : 'POST',
            token: current?.token,
            data: { nickname: name },
          });
          await transaction((state, settle, now) => {
            settle(now);
            if (!state.ranking) {
              state.ranking = {
                id: result.id, token: result.token, serverTime: result.serverTime, clientTime: now,
                lastEvent: result.serverTime, lastLocal: now, version: 0, events: [],
              };
            }
            state.ranking.nickname = result.nickname;
          });
          if (!canSave()) throw new ApiError(507, 'storage');
          input.value = result.nickname;
        });
        formStatus.textContent = 'Ник сохранён.';
        if (refreshTask) await refreshTask;
        await refresh();
      } catch (error) {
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
      if (!document.hidden && document.hasFocus()) scheduleSync(0);
    }, 30_000);
    setInterval(() => {
      if (dialog.open && !document.hidden) refresh();
    }, 45_000);

    return { purchase: () => scheduleSync(3200) };
  }

  globalThis.MasyaRanking = Object.freeze({ record, mount });
})();
