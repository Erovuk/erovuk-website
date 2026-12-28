'use strict';

(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const api = (globalThis.MASYA_API_URL || (local ? 'http://127.0.0.1:8787' : '')).replace(/\/$/, '');
  const batchSize = 512;
  const maxPending = 40_000;
  const offlineMessage = 'Нет соединения.';
  const startGrace = 2000;

  function randomNickname() {
    const adjectives = ['Пушистый', 'Рыжий', 'Снежный', 'Тихий', 'Лунный', 'Шустрый', 'Звёздный', 'Добрый'];
    const names = ['Мурчик', 'Пушок', 'Барс', 'Хвостик', 'Котёнок', 'Тигр', 'Снежок', 'Филин'];
    const pick = list => list[Math.floor(Math.random() * list.length)];
    return pick(adjectives) + ' ' + pick(names) + ' ' + (100 + Math.floor(Math.random() * 900));
  }

  function newDraft(now) {
    return { events: [], serverTime: 0, clientTime: now, lastEvent: 0, lastLocal: now };
  }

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
    constructor(status, code, detail, payload) {
      super(code);
      this.status = status;
      this.detail = detail;
      this.payload = payload;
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
    if (!response.ok) throw new ApiError(response.status, result.error, result.message, result);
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

  function mount({ transaction, readRanking, readPending, readGuestNickname, resetLocal, canSave }) {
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
    let leaderboardTask;
    let lastLeaderboard;
    let leaderboardRetryAt = 0;

    function loadLeaderboard() {
      leaderboardTask ??= request('leaderboard').then(board => {
        lastLeaderboard = board;
        return board;
      }).catch(error => {
        if (error.status === 429 || error.status === 503) leaderboardRetryAt = Date.now() + 30_000;
        throw error;
      }).finally(() => { leaderboardTask = null; });
      return leaderboardTask;
    }

    const ticker = document.querySelector('#wx-ranking-leader');

    async function showLeader() {
      if (document.hidden || !navigator.onLine) return;
      const board = dialog.open || Date.now() < leaderboardRetryAt
        ? lastLeaderboard
        : await loadLeaderboard().catch(() => lastLeaderboard);
      if (document.hidden) return;
      const leader = board?.players?.[0];
      if (!leader) {
        ticker.replaceChildren();
        ticker.removeAttribute('title');
        return;
      }
      const line = document.createElement('span');
      line.textContent = 'Топ-1 · ' + leader.nickname + ' · ' + format.format(leader.balance) + ' мурчиков';
      ticker.title = line.textContent;
      ticker.replaceChildren(line);
    }

    if (ticker && api) {
      showLeader();
      setInterval(showLeader, 20_000);
    }
    let timer;
    let syncWarning = '';
    let skipHistory = false;
    let preparing;
    let enrolling;
    let retryEnrollmentAt = 0;
    let editingNickname = false;
    let lastProfileCheck = 0;

    async function applyReset(token, result) {
      if (!Number.isSafeInteger(result?.progressEpoch) || !Number.isSafeInteger(result.version) ||
          !Number.isSafeInteger(result.serverTime)) return;
      const current = readRanking();
      if (current?.token !== token || result.progressEpoch <= (current.progressEpoch ?? 0)) return;
      const reset = await transaction((state, _, now) => {
        const ranking = state.ranking;
        if (ranking?.token !== token || result.progressEpoch <= (ranking.progressEpoch ?? 0)) return false;
        resetLocal(state, now);
        Object.assign(ranking, {
          progressEpoch: result.progressEpoch, version: result.version, events: [],
          serverTime: result.serverTime, clientTime: now, lastEvent: result.serverTime, lastLocal: now,
          prejoinThrough: 0, overflow: false,
        });
        return true;
      });
      if (reset) {
        syncWarning = 'Прогресс сброшен.';
        syncStatus.textContent = syncWarning;
      }
    }

    async function checkProfile(token) {
      if (!token || !api || !navigator.onLine || Date.now() - lastProfileCheck < 60000) return;
      lastProfileCheck = Date.now();
      await applyReset(token, await request('players/me', { token }));
    }

    function identity(ranking = readRanking()) {
      if (!editingNickname && !form.matches(':focus-within')) input.value = ranking?.nickname || readGuestNickname() || '';
      submit.textContent = ranking ? 'Сменить ник' : skipHistory ? 'Участвовать без переноса' : 'Участвовать';
    }
    input.addEventListener('input', () => { editingNickname = true; });

    function prepare() {
      if (preparing) return preparing;
      if (!api || !navigator.onLine || !navigator.locks || !canSave() || readRanking() || readPending()?.ticket) return;
      preparing = navigator.locks.request('masya-ranking-ticket', async () => {
        const sentAt = await transaction((state, _, now) => {
          if (state.ranking || state.rankingDraft?.ticket) return null;
          state.rankingDraft ??= newDraft(now);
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

    async function sync({ keepalive = false, checkIdle = true } = {}) {
      if (!api || !navigator.onLine || !readRanking() || !navigator.locks || !canSave()) return;
      return navigator.locks.request('masya-ranking-sync', { ifAvailable: keepalive }, async lock => {
        if (!lock) return;
        const batch = await transaction((state, settle, now) => {
          const ranking = state.ranking;
          if (!ranking) return null;
          settle(now);
          const hasPassiveIncome = MasyaEconomy.goods.some(([id, , , rate]) => rate > 0 && state.levels[id] > 0);
          if (hasPassiveIncome && now - ranking.lastLocal >= 1000) record(ranking, now, 'p');
          return {
            token: ranking.token,
            base: ranking.version,
            progressEpoch: ranking.progressEpoch ?? 0,
            events: ranking.events.slice(0, batchSize),
          };
        }, { background: true });
        if (!batch?.events.length) {
          if (!keepalive && checkIdle) await checkProfile(batch?.token);
          return;
        }
        let response;
        try {
          response = await request('progress/sync', {
            method: 'POST', token: batch.token,
            data: { base: batch.base, progressEpoch: batch.progressEpoch, events: batch.events }, keepalive,
          });
        } catch (error) {
          if (error.message !== 'progress_reset') throw error;
          await applyReset(batch.token, error.payload);
          return;
        }
        const { version, limited } = response;
        if (!Number.isSafeInteger(version) || version <= batch.base) throw new ApiError(409, 'version');
        const pending = await transaction(state => {
          const ranking = state.ranking;
          if (ranking?.token !== batch.token || (ranking.progressEpoch ?? 0) !== batch.progressEpoch ||
              version <= ranking.version) return 0;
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
        if (!window.confirm('Вы хотите пожаловаться на никнейм «' + entry.nickname + '»?')) return;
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
      let entries = data.players;
      if (me) {
        const listed = entries.find(entry => entry.id === me.id);
        const inTop = me.place !== null && me.place <= 100;
        if (listed || inTop) {
          // The authenticated response already includes the latest wallet and place.
          entries = entries.filter(entry => entry.id !== me.id).map((entry, index) => {
            const place = index + 1;
            return { ...entry, place: inTop && place >= me.place ? place + 1 : place };
          });
          if (inTop) entries.push(me);
          entries = entries.filter(entry => entry.place <= 100).sort((a, b) => a.place - b.place);
        }
      }
      for (const entry of entries) {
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
      table.hidden = !entries.length;
      status.textContent = entries.length ? '' : 'Пока нет участников.';
      own.hidden = !me;
      nicknameReview.textContent = me?.nicknameNeedsChange ? 'Смени ник, чтобы снова появиться в рейтинге.' : '';
      own.textContent = me ? (
        (me.place === null ? 'Место скрыто' : 'Твоё место: ' + format.format(me.place)) +
        ' · Мурчики: ' + format.format(me.balance)
      ) : '';
    }

    function refresh() {
      if (refreshTask || Date.now() < leaderboardRetryAt) return refreshTask;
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
          await sync({ checkIdle: false });
        } catch (error) {
          problem = errorText(error);
        }
        const profile = readRanking();
        const [publicResult, ownResult] = await Promise.allSettled([
          loadLeaderboard(),
          profile ? request('leaderboard/me', { token: profile.token }) : null,
        ]);
        if (publicResult.status === 'rejected') throw publicResult.reason;
        const me = ownResult.status === 'fulfilled' ? ownResult.value : null;
        if (me && profile) await applyReset(profile.token, me);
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

    async function saveProfile(name, automatic = false) {
      return navigator.locks.request('masya-ranking-profile', async () => {
        const current = readRanking();
        if (automatic && current) return false;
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
        if (automatic && !history) return false;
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
              lastEvent: result.serverTime, lastLocal: now, version: result.version ?? 0, events: [],
              progressEpoch: result.progressEpoch ?? 0,
            };
            if (result.progressEpoch > 0) {
              resetLocal(state, now);
            } else if (history && accepted?.ticket === history.ticket) {
              Object.assign(state.ranking, {
                serverTime: accepted.serverTime, clientTime: accepted.clientTime,
                lastEvent: accepted.lastEvent, lastLocal: accepted.lastLocal,
                version: result.version, events: accepted.events.slice(result.version),
                prejoinThrough: accepted.events.length,
                overflow: accepted.overflow,
              });
            }
            state.rankingDraft = null;
            state.guestNickname = null;
          }
          state.ranking.nickname = result.nickname;
        });
        if (!canSave()) throw new ApiError(507, 'storage');
        if (!automatic || !editingNickname) {
          input.value = result.nickname;
          editingNickname = false;
        }
        skipHistory = false;
        identity();
        return true;
      });
    }

    function profileError(error) {
      if (error.message === 'prejoin' || error.message === 'prejoin_claimed') {
        skipHistory = true;
        identity();
      }
      formStatus.textContent = error.message === 'storage' ? 'Не удалось сохранить профиль.' : errorText(error);
    }

    async function refreshAfterProfile() {
      if (refreshTask) await refreshTask;
      if (dialog.open) await refresh();
      else scheduleSync(0);
    }

    function autoEnroll() {
      if (enrolling || skipHistory || !api || !navigator.onLine || !navigator.locks ||
          !canSave() || readRanking() || Date.now() < retryEnrollmentAt) return;
      const name = readGuestNickname();
      if (!name) return;
      retryEnrollmentAt = Date.now() + 5000;
      enrolling = saveProfile(name, true).then(created => {
        if (!created) return;
        formStatus.textContent = '';
        return refreshAfterProfile();
      }).catch(profileError).finally(() => { enrolling = null; });
      return enrolling;
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!navigator.locks || !canSave()) {
        formStatus.textContent = 'В этом браузере участие недоступно.';
        return;
      }
      submit.disabled = true;
      formStatus.textContent = 'Сохраняем…';
      try {
        await saveProfile(input.value);
        formStatus.textContent = 'Ник сохранён.';
        await refreshAfterProfile();
      } catch (error) {
        profileError(error);
      } finally {
        submit.disabled = false;
      }
    });

    trigger.addEventListener('click', () => {
      dialog.showModal();
      autoEnroll();
      refresh();
    });
    find('close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }));
    retry.addEventListener('click', refresh);
    addEventListener('online', async () => {
      lastProfileCheck = 0;
      prepare();
      autoEnroll();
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
        autoEnroll();
        scheduleSync(0);
      }
    }, 30_000);
    setInterval(() => {
      if (dialog.open && !document.hidden) refresh();
    }, 10_000);

    prepare();
    autoEnroll();
    checkProfile(readRanking()?.token).catch(() => {});
    return { purchase: () => scheduleSync(3200), afterPet: autoEnroll };
  }

  globalThis.MasyaRanking = Object.freeze({ record, readDraft, newDraft, randomNickname, mount });
})();
