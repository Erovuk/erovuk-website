'use strict';

(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const api = (globalThis.MASYA_API_URL || (local ? 'http://127.0.0.1:8787' : '')).replace(/\/$/, '');
  const batchSize = 512;
  const maxPending = 40_000;
  const offlineMessage = 'Нет соединения. Игра продолжает сохраняться на этом устройстве.';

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
    constructor(status, code) {
      super(code);
      this.status = status;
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
    if (!response.ok) throw new ApiError(response.status, result.error);
    return result;
  }

  const messages = {
    nickname: 'Ник должен содержать 2–24 символа. Можно использовать кириллицу, латиницу, цифры, пробелы, точку, дефис и подчёркивание.',
    nickname_reserved: 'Этот ник зарезервирован. Выбери другой.',
    token: 'Профиль рейтинга недоступен. Возможно, тестовая база была сброшена.',
    blocked: 'Этот профиль заблокирован в рейтинге.',
    version: 'Очередь расходится с версией сервера. Мурчики сохранены в игре.',
    unverified: 'Сервер пока не подтвердил часть прогресса. Мурчики сохранены в игре.',
    rate_limit: 'Слишком много запросов. Попробуй через несколько секунд.',
  };
  const errorText = error => messages[error.message] || 'Не удалось связаться с рейтингом. Можно продолжать играть.';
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
    const retry = find('retry');
    let refreshTask;
    let timer;
    let syncWarning = '';

    function identity(ranking = readRanking()) {
      if (!ranking) input.value = '';
      if (ranking && input !== document.activeElement && !form.matches(':focus-within')) input.value = ranking.nickname;
      submit.textContent = ranking ? 'Сменить ник' : 'Участвовать';
      find('migration').hidden = !!ranking;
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
        syncWarning = limited ? 'Часть слишком частых действий пропущена при проверке.' : '';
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

    function render(data, me) {
      const rows = document.createDocumentFragment();
      for (const entry of data.players) {
        const row = document.createElement('tr');
        if (entry.place <= 3) row.classList.add('wx-ranking-medal-' + entry.place);
        if (entry.id === me?.id) row.classList.add('wx-ranking-self');
        for (const text of [entry.place, entry.nickname, format.format(entry.balance)]) {
          const cell = row.insertCell();
          cell.textContent = text;
        }
        rows.append(row);
      }
      list.replaceChildren(rows);
      table.hidden = !data.players.length;
      status.textContent = data.players.length ? '' : 'В рейтинге пока никто не участвует.';
      own.hidden = !me;
      own.textContent = me ? (
        (me.place === null ? 'Место скрыто' : 'Твоё место: ' + format.format(me.place)) +
        ' · Мурчики: ' + format.format(me.balance)
      ) : '';
    }

    function refresh() {
      if (refreshTask) return refreshTask;
      if (!api) {
        status.textContent = 'Для этой версии сайта ещё не подключён сервер рейтинга.';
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
        render(publicResult.value, me);
        if (ownResult.status === 'rejected') problem ||= errorText(ownResult.reason);
        if (!problem && profile?.overflow) problem = 'Очередь была переполнена. Часть игры осталась только в локальном сохранении.';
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
        formStatus.textContent = 'Для участия нужен браузер с доступом к локальному сохранению и Web Locks.';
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
        formStatus.textContent = error.message === 'storage' ? 'Браузер не смог сохранить профиль рейтинга.' : errorText(error);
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
