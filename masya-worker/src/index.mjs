import { initialState, InvalidProgress, maxEvents, replay } from './progress.mjs';

const bodyLimit = 32 * 1024;
const tokenPattern = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([0-9a-f]{64})$/;
const publicFields = 'id, nickname, balance';
const privateFields = publicFields + ', total_earned, state_json, save_version, created_at, updated_at, last_seen_at, status';

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function body(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    throw new HttpError(415, 'content_type');
  }
  if (Number(request.headers.get('Content-Length')) > bodyLimit) throw new HttpError(413, 'body_size');
  const buffer = new Uint8Array(bodyLimit);
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'json');
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > bodyLimit) {
      await reader.cancel();
      throw new HttpError(413, 'body_size');
    }
    buffer.set(value, length);
    length += value.length;
  }
  try {
    const result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new HttpError(400, 'json');
  }
}

const homoglyphs = Object.fromEntries([...('авсенкортухіѕ')].map((letter, i) => [letter, 'abcehkoptyxis'[i]]));
const reserved = /admin|moderator|support|official|erovuk|админ|модератор|поддержка|официал|владелец|команда|еровук/u;

function nickname(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'nickname');
  const name = value.normalize('NFKC').trim().replace(/ +/g, ' ');
  const length = [...name].length;
  if (length < 2 || length > 24 ||
      !/^[\p{Script=Latin}\p{Script=Cyrillic}0-9 _.-]+$/u.test(name) ||
      !/[\p{L}0-9]/u.test(name)) throw new HttpError(400, 'nickname');
  const plain = name.toLowerCase().normalize('NFD').replace(/[^\p{L}0-9]/gu, '');
  const similar = [...plain].map(letter => homoglyphs[letter] || letter).join('')
    .replace(/[013457]/g, digit => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' })[digit]);
  if (reserved.test(plain) || reserved.test(similar)) throw new HttpError(400, 'nickname_reserved');
  return name;
}

const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');

async function tokenHash(token) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
}

async function limit(binding, key) {
  if (!(await binding.limit({ key })).success) throw new HttpError(429, 'rate_limit');
}

async function authorize(request, env) {
  // D1 matches both the public id and the digest of the random bearer secret.
  const match = tokenPattern.exec((request.headers.get('Authorization') ?? '').replace(/^Bearer /i, ''));
  if (!match || !/^Bearer /i.test(request.headers.get('Authorization'))) throw new HttpError(401, 'token');
  const player = await env.DB.prepare('SELECT ' + privateFields + ' FROM players WHERE id = ? AND token_hash = ?')
    .bind(match[1], await tokenHash(match[2])).first();
  if (!player) throw new HttpError(401, 'token');
  if (player.status === 'blocked') throw new HttpError(403, 'blocked');
  await limit(env.PLAYER_LIMIT, player.id);
  return player;
}

function view(player) {
  return {
    id: player.id,
    nickname: player.nickname,
    balance: player.balance,
    totalEarned: player.total_earned,
    version: player.save_version,
  };
}

async function markSeen(db, player, now) {
  if (now - player.last_seen_at >= 86400000) {
    await db.prepare('UPDATE players SET last_seen_at = MAX(last_seen_at, ?) WHERE id = ?')
      .bind(now, player.id).run();
  }
}

async function rank(db, player) {
  if (player.status !== 'active') return null;
  const row = await db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM players WHERE status = 'active' AND balance > ?)
      + (SELECT COUNT(*) FROM players WHERE status = 'active' AND balance = ? AND created_at < ?)
      + (SELECT COUNT(*) FROM players WHERE status = 'active' AND balance = ? AND created_at = ? AND id < ?)
      + 1 AS place
  `).bind(player.balance, player.balance, player.created_at, player.balance, player.created_at, player.id).first();
  return row.place;
}

async function logProgress(db, id, now, reason) {
  await db.prepare('INSERT OR IGNORE INTO suspicious_progress (player_id, minute, reason) VALUES (?, ?, ?)')
    .bind(id, Math.floor(now / 60000), reason).run();
}

async function synchronize(request, env, player, now, context) {
  const { base, events } = await body(request);
  if (!Number.isSafeInteger(base) || base < 0 || !Array.isArray(events) ||
      events.length < 1 || events.length > maxEvents || !Number.isSafeInteger(base + events.length)) {
    throw new HttpError(400, 'progress');
  }
  if (base < player.save_version) return json({ version: player.save_version });
  if (base > player.save_version) return json({ error: 'version', version: player.save_version }, 409);
  if (base && now - player.updated_at < 2000) throw new HttpError(429, 'rate_limit');

  let result;
  try {
    result = replay(JSON.parse(player.state_json), events, now);
  } catch (error) {
    if (!(error instanceof InvalidProgress)) throw error;
    if (error.message !== 'time' || events.some(event => Array.isArray(event) && event[0] > now + 30_000)) {
      context.waitUntil(logProgress(env.DB, player.id, now, error.message).catch(console.error));
    }
    return json({ error: 'unverified', reason: error.message }, 422);
  }

  const version = base + events.length;
  const update = await env.DB.prepare(`
    UPDATE players
    SET balance = ?, total_earned = ?, state_json = ?, save_version = ?, updated_at = ?, last_seen_at = ?
    WHERE id = ? AND save_version = ? AND state_json = ? AND status != 'blocked'
  `).bind(result.balance, result.totalEarned, JSON.stringify(result.state), version, now, now,
    player.id, base, player.state_json).run();
  if (!update.meta.changes) {
    const latest = await env.DB.prepare('SELECT save_version, status FROM players WHERE id = ?').bind(player.id).first();
    if (!latest || latest.status === 'blocked') throw new HttpError(403, 'blocked');
    if (latest.save_version === base) throw new HttpError(409, 'changed');
    return json({ version: latest.save_version });
  }
  if (result.limited) context.waitUntil(logProgress(env.DB, player.id, now, 'frequency').catch(console.error));
  return json({ version, limited: result.limited });
}

async function route(request, env, context) {
  const { pathname } = new URL(request.url);
  const now = Date.now();
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  await limit(env.API_LIMIT, ip);
  switch (request.method + ' ' + pathname) {
    case 'GET /api/health':
      await env.DB.prepare('SELECT id FROM players LIMIT 1').first();
      return json({ ok: true });
    case 'POST /api/players': {
      await limit(env.CREATE_LIMIT, ip);
      const name = nickname((await body(request)).nickname);
      const id = crypto.randomUUID();
      const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
      await env.DB.prepare(`
        INSERT INTO players (id, token_hash, nickname, state_json, created_at, updated_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(id, await tokenHash(secret), name, JSON.stringify(initialState(now)), now, now, now).run();
      return json({ id, token: id + '.' + secret, nickname: name, serverTime: now }, 201);
    }
    case 'GET /api/leaderboard': {
      const cache = globalThis.caches?.default;
      const key = new Request(new URL('/api/leaderboard', request.url));
      const saved = await cache?.match(key);
      if (saved) return saved;
      const { results } = await env.DB.prepare(`
        SELECT ${publicFields} FROM players WHERE status = 'active'
        ORDER BY balance DESC, created_at, id LIMIT 100
      `).all();
      const response = json({ players: results.map((player, index) => ({ ...player, place: index + 1 })) });
      response.headers.set('Cache-Control', 'public, max-age=15');
      if (cache) context.waitUntil(cache.put(key, response.clone()).catch(console.error));
      return response;
    }
    case 'GET /api/players/me': {
      const player = await authorize(request, env);
      await markSeen(env.DB, player, now);
      return json(view(player));
    }
    case 'PATCH /api/players/me': {
      const player = await authorize(request, env);
      const name = nickname((await body(request)).nickname);
      const changed = await env.DB.prepare(`
        UPDATE players SET nickname = ?, last_seen_at = MAX(last_seen_at, ?)
        WHERE id = ? AND status != 'blocked'
      `).bind(name, now, player.id).run();
      if (!changed.meta.changes) throw new HttpError(403, 'blocked');
      return json({ ...view(player), nickname: name });
    }
    case 'GET /api/leaderboard/me': {
      const player = await authorize(request, env);
      await markSeen(env.DB, player, now);
      return json({ ...view(player), place: await rank(env.DB, player) });
    }
    case 'POST /api/progress/sync':
      return synchronize(request, env, await authorize(request, env), now, context);
    default:
      throw new HttpError(404, 'not_found');
  }
}

export default {
  async fetch(request, env, context) {
    const origin = request.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').map(entry => entry.trim());
    if (origin && !allowed.includes(origin)) return json({ error: 'origin' }, 403);
    let response;
    try {
      response = request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await route(request, env, context);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      response = error instanceof HttpError ? json({ error: error.message }, error.status) : json({ error: 'unavailable' }, 503);
      if (response.status === 429) response.headers.set('Retry-After', '5');
    }
    // Cached responses may have immutable headers and are shared across allowed origins.
    const headers = new Headers(response.headers);
    headers.append('Vary', 'Origin');
    if (origin) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      headers.set('Access-Control-Max-Age', '86400');
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
