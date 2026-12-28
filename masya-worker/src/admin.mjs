import { page, loginPage, playersPage, journalPage, confirmProfileAction, css } from './admin-view.mjs';
import { moderateNickname } from './nickname.mjs';
import { initialState } from './progress.mjs';
import { readWorkersUsage } from './admin-usage.mjs';

const cookieName = '__Host-masya-admin';
const sessionSeconds = 2 * 60 * 60;
const perPage = 50;
const encoder = new TextEncoder();
const playerId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const keyFormat = /^[a-f0-9]{64}$/;
const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
};

const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
const fromHex = str => Uint8Array.from(str.match(/.{2}/g), byte => Number.parseInt(byte, 16));

function respond(body, status = 200, type = 'text/html; charset=utf-8', extra = {}) {
  return new Response(body, { status, headers: { ...headers, 'Content-Type': type, ...extra } });
}

function cookie(value, age) {
  return cookieName + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + age;
}

function redirect(location, value) {
  const extra = value === undefined ? {} : { 'Set-Cookie': cookie(value, value ? sessionSeconds : 0) };
  return respond(null, 303, 'text/plain; charset=utf-8', { Location: location, ...extra });
}

function sessionKey(env) {
  return crypto.subtle.importKey('raw', fromHex(env.ADMIN_SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function hash(value) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function newSession(key) {
  const expiration = Math.floor(Date.now() / 1000) + sessionSeconds;
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const message = expiration + '.' + nonce;
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('session:' + message));
  return message + '.' + hex(signature);
}

async function activeSession(request, env) {
  const entry = request.headers.get('Cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='));
  const token = entry?.slice(cookieName.length + 1) ?? '';
  const match = /^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(token);
  const now = Math.floor(Date.now() / 1000);
  if (!match || Number(match[1]) <= now) return null;
  const valid = await crypto.subtle.verify('HMAC', await sessionKey(env), fromHex(match[3]), encoder.encode('session:' + match[1] + '.' + match[2]));
  if (!valid) return null;
  const digest = await hash(token);
  const revoked = await env.DB.prepare('SELECT 1 FROM admin_session_revocations WHERE session_hash = ?').bind(digest).first();
  return revoked ? null : { digest, expiresAt: Number(match[1]) };
}

async function readForm(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return new URLSearchParams();
  const reader = request.body?.getReader();
  if (!reader) return new URLSearchParams();
  const bytes = new Uint8Array(512);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      return new URLSearchParams();
    }
    bytes.set(value, length);
    length += value.length;
  }
  return new URLSearchParams(new TextDecoder().decode(bytes.subarray(0, length)));
}

async function login(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) {
    return respond(loginPage('Попробуй через минуту.'), 429, undefined, { 'Retry-After': '60' });
  }
  const supplied = (await readForm(request)).get('key')?.trim() ?? '';
  if (!keyFormat.test(supplied)) return respond(loginPage('Неверный ключ.'), 401);
  const key = await sessionKey(env);
  const expected = await crypto.subtle.sign('HMAC', key, encoder.encode('login:' + env.ADMIN_KEY_HASH));
  const suppliedHash = await hash(supplied);
  const valid = await crypto.subtle.verify('HMAC', key, expected, encoder.encode('login:' + suppliedHash));
  if (!valid) return respond(loginPage('Неверный ключ.'), 401);
  return redirect('/', await newSession(key));
}

function selection(url) {
  const number = Number(url.searchParams.get('page'));
  return {
    query: (url.searchParams.get('q') ?? '').trim().slice(0, 64),
    number: Number.isSafeInteger(number) && number > 0 && number <= 100_000 ? number : 1,
  };
}

function listUrl(selected, number = selected.number, notice, path = '/') {
  const params = new URLSearchParams();
  if (selected.query) params.set('q', selected.query);
  if (number > 1) params.set('page', String(number));
  if (notice) params.set('notice', notice);
  return params.size ? path + '?' + params.toString() : path;
}

async function listPlayers(env, url, archived = false) {
  const selected = selection(url);
  const { query, number } = selected;
  const path = archived ? '/archive' : '/';
  const usageTask = archived ? null : readWorkersUsage(env);
  const { results } = await env.DB.prepare(`
    SELECT id, nickname, balance, total_earned, last_seen_at, status, nickname_review, deleted_at,
      (SELECT COUNT(*) FROM suspicious_progress
       WHERE player_id = players.id AND minute >= ?) AS flags,
      (SELECT COUNT(*) FROM nickname_reports
       WHERE player_id = players.id AND nickname_revision = players.nickname_revision) AS reports
    FROM players
    WHERE deleted_at IS ${archived ? 'NOT NULL' : 'NULL'} AND (? = '' OR instr(lower(nickname), lower(?)) > 0 OR id = ?)
    ORDER BY ${archived ? 'deleted_at DESC, id' : 'balance DESC, created_at, id'}
    LIMIT ? OFFSET ?
  `).bind(Math.floor(Date.now() / 60000) - 7 * 24 * 60, query, query, query.toLowerCase(), perPage + 1, (number - 1) * perPage).all();

  return respond(playersPage({
    rows: results.slice(0, perPage), query, number, notice: url.searchParams.get('notice'), archived, path, usage: await usageTask,
    previous: number > 1 ? listUrl(selected, number - 1, null, path) : '',
    next: results.length > perPage ? listUrl(selected, number + 1, null, path) : '',
    queryString: listUrl(selected).slice(1),
  }));
}

async function listJournal(env, url) {
  const selected = selection(url);
  const { query, number } = selected;
  const { results } = await env.DB.prepare(`
    SELECT id, player_id, action, actor, old_nickname, new_nickname, reason, created_at
    FROM moderation_log WHERE ? = '' OR player_id = ? ORDER BY id DESC LIMIT ? OFFSET ?
  `).bind(query, query, perPage + 1, (number - 1) * perPage).all();
  return respond(journalPage({
    rows: results.slice(0, perPage), query, number,
    previous: number > 1 ? listUrl(selected, number - 1, null, '/journal') : '',
    next: results.length > perPage ? listUrl(selected, number + 1, null, '/journal') : '',
  }));
}

const moderationActions = {
  hide: ["UPDATE players SET status = 'hidden' WHERE id = ? AND status = 'active' AND deleted_at IS NULL", 'hidden'],
  restore: ["UPDATE players SET status = 'active' WHERE id = ? AND status = 'hidden' AND nickname_review IS NULL AND deleted_at IS NULL", 'active'],
  block: ["UPDATE players SET status = 'blocked' WHERE id = ? AND status <> 'blocked' AND deleted_at IS NULL", 'blocked'],
  unblock: ["UPDATE players SET status = 'hidden' WHERE id = ? AND status = 'blocked' AND deleted_at IS NULL", 'unblocked'],
};

async function profileAction(request, env, url, id, action) {
  const selected = selection(url);
  if (request.method === 'GET') {
    const player = await env.DB.prepare('SELECT nickname, progress_epoch FROM players WHERE id = ? AND deleted_at IS NULL')
      .bind(id).first();
    if (!player) return redirect(listUrl(selected, selected.number, 'unchanged'));
    return respond(confirmProfileAction(action, player, url.pathname + url.search, listUrl(selected)));
  }
  const form = await readForm(request);
  const rawEpoch = form.get('epoch') ?? '';
  const epoch = Number(rawEpoch);
  if (form.get('confirm') !== 'yes' || !/^\d+$/.test(rawEpoch) || !Number.isSafeInteger(epoch)) {
    return redirect(listUrl(selected, selected.number, 'unchanged'));
  }
  const now = Date.now();
  const reset = action === 'reset';
  const result = reset ? await env.DB.prepare(`
    UPDATE players
    SET state_json = ?, balance = 0, total_earned = 0, save_version = 0,
        progress_epoch = progress_epoch + 1, updated_at = ?
    WHERE id = ? AND progress_epoch = ? AND deleted_at IS NULL
  `).bind(JSON.stringify(initialState(now)), now, id, epoch).run() : await env.DB.prepare(`
    UPDATE players SET status = 'blocked', deleted_at = ?
    WHERE id = ? AND progress_epoch = ? AND deleted_at IS NULL
  `).bind(now, id, epoch).run();
  return redirect(listUrl(selected, selected.number, result.meta.changes ? action : 'unchanged'));
}

async function restoreCard(request, env, url, id) {
  const selected = selection(url);
  const value = (await readForm(request)).get('deletedAt') ?? '';
  const deletedAt = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(deletedAt) || deletedAt <= 0) {
    return redirect(listUrl(selected, selected.number, 'unchanged', '/archive'));
  }
  const result = await env.DB.prepare(`
    UPDATE players
    SET status = COALESCE((
      SELECT old_status FROM moderation_log
      WHERE player_id = players.id AND action = 'delete' AND old_status IN ('active', 'hidden', 'blocked')
      ORDER BY id DESC LIMIT 1
    ), 'hidden'), deleted_at = NULL
    WHERE id = ? AND deleted_at = ?
  `).bind(id, deletedAt).run();
  return redirect(result.meta.changes
    ? listUrl({ query: id }, 1, 'card_restored')
    : listUrl(selected, selected.number, 'unchanged', '/archive'));
}

async function moderate(request, env, url, id, action) {
  const selected = selection(url);
  let result;
  let success;
  if (action === 'rename') {
    const checked = moderateNickname((await readForm(request)).get('nickname'));
    if (checked.error) return redirect(listUrl(selected, selected.number, checked.error));
    result = await env.DB.prepare(`
      UPDATE players SET nickname = ?, nickname_review = NULL, nickname_revision = nickname_revision + 1
      WHERE id = ? AND (nickname <> ? OR nickname_review IS NOT NULL) AND deleted_at IS NULL
    `).bind(checked.nickname, id, checked.nickname).run();
    success = 'renamed';
  } else {
    const [sql, message] = moderationActions[action];
    result = await env.DB.prepare(sql).bind(id).run();
    success = message;
  }
  return redirect(listUrl(selected, selected.number, result.meta.changes ? success : 'unchanged'));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== env.ADMIN_ORIGIN) return respond(page('<h1>Страница недоступна</h1>'), 404);
    if (request.method === 'GET' && url.pathname === '/admin.css') return respond(css, 200, 'text/css; charset=utf-8');
    if (!keyFormat.test(env.ADMIN_KEY_HASH ?? '') || !keyFormat.test(env.ADMIN_SESSION_KEY ?? '')) {
      return respond(page('<h1>Вход недоступен</h1>'), 503);
    }
    if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) {
      return respond(page('<h1>Доступ закрыт</h1>'), 403);
    }
    try {
      if (request.method === 'POST' && url.pathname === '/login') return await login(request, env);
      const session = await activeSession(request, env);
      if (request.method === 'GET' && url.pathname === '/') {
        return session ? await listPlayers(env, url) : respond(loginPage());
      }
      if (!session) return respond(page('<h1>Доступ закрыт</h1><a href="/">Войти</a>'), 403);
      if (request.method === 'GET' && url.pathname === '/journal') return await listJournal(env, url);
      if (request.method === 'GET' && url.pathname === '/archive') return await listPlayers(env, url, true);
      if (request.method === 'POST' && url.pathname === '/logout') {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM admin_session_revocations WHERE expires_at <= ?').bind(Math.floor(Date.now() / 1000)),
          env.DB.prepare('INSERT OR IGNORE INTO admin_session_revocations (session_hash, expires_at) VALUES (?, ?)')
            .bind(session.digest, session.expiresAt),
        ]);
        return redirect('/', '');
      }
      const [, resource, id, action, trailing] = url.pathname.split('/');
      if (resource === 'players' && playerId.test(id ?? '') && trailing === undefined) {
        if (request.method === 'POST' && action === 'restore-card') return await restoreCard(request, env, url, id);
        if ((request.method === 'GET' || request.method === 'POST') && (action === 'reset' || action === 'delete')) {
          return await profileAction(request, env, url, id, action);
        }
        if (request.method === 'POST' && (action === 'rename' || Object.hasOwn(moderationActions, action))) {
          return await moderate(request, env, url, id, action);
        }
      }
      return respond(page('<h1>Страница недоступна</h1><a href="/">К списку игроков</a>'), 404);
    } catch (error) {
      console.error('Masya administration request failed:', error.name);
      return respond(page('<h1>Не удалось выполнить запрос</h1><a href="/">Попробовать снова</a>'), 503);
    }
  },
};
