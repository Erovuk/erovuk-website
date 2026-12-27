import { page, loginPage, playersPage, css } from './admin-view.mjs';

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
  'X-Content-Type-Options': 'nosniff',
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

async function newSession(key) {
  const expiration = Math.floor(Date.now() / 1000) + sessionSeconds;
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const message = expiration + '.' + nonce;
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('session:' + message));
  return message + '.' + hex(signature);
}

async function hasSession(request, env) {
  const entry = request.headers.get('Cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='));
  const match = /^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(entry?.slice(cookieName.length + 1) ?? '');
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return false;
  return crypto.subtle.verify('HMAC', await sessionKey(env), fromHex(match[3]), encoder.encode('session:' + match[1] + '.' + match[2]));
}

async function readKey(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return '';
  const reader = request.body?.getReader();
  if (!reader) return '';
  const bytes = new Uint8Array(512);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      return '';
    }
    bytes.set(value, length);
    length += value.length;
  }
  return new URLSearchParams(new TextDecoder().decode(bytes.subarray(0, length))).get('key')?.trim() ?? '';
}

async function login(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) {
    return respond(loginPage('Попробуй через минуту.'), 429, undefined, { 'Retry-After': '60' });
  }
  const supplied = await readKey(request);
  if (!keyFormat.test(supplied)) return respond(loginPage('Неверный ключ.'), 401);
  const key = await sessionKey(env);
  const expected = await crypto.subtle.sign('HMAC', key, encoder.encode('login:' + env.ADMIN_KEY_HASH));
  const suppliedHash = hex(await crypto.subtle.digest('SHA-256', encoder.encode(supplied)));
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

function listUrl(selected, number = selected.number, notice) {
  const params = new URLSearchParams();
  if (selected.query) params.set('q', selected.query);
  if (number > 1) params.set('page', String(number));
  if (notice) params.set('notice', notice);
  return params.size ? '/?' + params.toString() : '/';
}

async function listPlayers(env, url) {
  const selected = selection(url);
  const { query, number } = selected;
  const { results } = await env.DB.prepare(`
    SELECT id, nickname, balance, total_earned, last_seen_at, status,
      (SELECT COUNT(*) FROM suspicious_progress
       WHERE player_id = players.id AND minute >= ?) AS flags
    FROM players
    WHERE ? = '' OR instr(lower(nickname), lower(?)) > 0 OR id = ?
    ORDER BY balance DESC, created_at, id
    LIMIT ? OFFSET ?
  `).bind(Math.floor(Date.now() / 60000) - 7 * 24 * 60, query, query, query.toLowerCase(), perPage + 1, (number - 1) * perPage).all();

  return respond(playersPage({
    rows: results.slice(0, perPage), query, number, notice: url.searchParams.get('notice'),
    previous: number > 1 ? listUrl(selected, number - 1) : '',
    next: results.length > perPage ? listUrl(selected, number + 1) : '',
    queryString: listUrl(selected).slice(1),
  }));
}

async function moderate(env, url, id, action) {
  const status = action === 'hide' ? 'hidden' : 'active';
  const previous = action === 'hide' ? 'active' : 'hidden';
  const result = await env.DB.prepare('UPDATE players SET status = ? WHERE id = ? AND status = ?')
    .bind(status, id, previous).run();
  const selected = selection(url);
  return redirect(listUrl(selected, selected.number, result.meta.changes ? status : 'unchanged'));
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
      const authenticated = await hasSession(request, env);
      if (request.method === 'GET' && url.pathname === '/') {
        return authenticated ? await listPlayers(env, url) : respond(loginPage());
      }
      if (!authenticated) return respond(page('<h1>Доступ закрыт</h1><a href="/">Войти</a>'), 403);
      if (request.method === 'POST' && url.pathname === '/logout') return redirect('/', '');
      const [, resource, id, action, trailing] = url.pathname.split('/');
      if (request.method === 'POST' && resource === 'players' && playerId.test(id ?? '') &&
          (action === 'hide' || action === 'restore') && trailing === undefined) {
        return await moderate(env, url, id, action);
      }
      return respond(page('<h1>Страница недоступна</h1><a href="/">К списку игроков</a>'), 404);
    } catch (error) {
      console.error('Masya administration request failed:', error.name);
      return respond(page('<h1>Не удалось выполнить запрос</h1><a href="/">Попробовать снова</a>'), 503);
    }
  },
};
