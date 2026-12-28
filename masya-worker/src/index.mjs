import { initialState, InvalidProgress, maxEvents, replay } from './progress.mjs';
import { moderateNickname, nicknameMessages } from './nickname.mjs';
import { makeTicket, readTicket, secretPattern, hex } from './prejoin.mjs';

const bodyLimit = 32 * 1024;
const day = 86400_000;
const tokenPattern = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([0-9a-f]{64})$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const visible = "status = 'active' AND nickname_review IS NULL AND deleted_at IS NULL";
const publicFields = 'id, nickname, balance';
const privateFields = publicFields + ', total_earned, state_json, save_version, created_at, updated_at, last_seen_at, status, nickname_revision, nickname_changed_at, nickname_review, progress_epoch';

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

function leaderboardCacheKey(request) {
  return new Request(new URL('/api/leaderboard?schema=2', request.url));
}

async function invalidateLeaderboard(request) {
  try {
    await globalThis.caches?.default?.delete(leaderboardCacheKey(request));
  } catch (error) {
    console.error('Leaderboard cache could not be invalidated', error);
  }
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

function nickname(value) {
  const result = moderateNickname(value);
  if (result.error) throw new HttpError(400, result.error);
  return result.nickname;
}

async function tokenHash(token) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
}

async function register(request, env, now) {
  const { nickname: proposed, history } = await body(request);
  const name = nickname(proposed);
  let id = crypto.randomUUID();
  let secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  let imported = { state: initialState(now), balance: 0, totalEarned: 0 };
  let version = 0;
  if (history !== undefined) {
    if (!history || !Array.isArray(history.events) || history.events.length > maxEvents ||
        typeof history.claimKey !== 'string' || !secretPattern.test(history.claimKey)) {
      throw new HttpError(422, 'prejoin');
    }
    const ticket = await readTicket(env.PREJOIN_SIGNING_KEY, history.ticket, now);
    if (!ticket) throw new HttpError(422, 'prejoin');
    id = ticket.id;
    secret = history.claimKey;
    if (history.events.length) {
      try {
        imported = replay(initialState(ticket.startedAt), history.events, now);
      } catch (error) {
        if (!(error instanceof InvalidProgress)) throw error;
        throw new HttpError(422, 'prejoin');
      }
      version = history.events.length;
    } else {
      imported.state = initialState(ticket.startedAt);
    }
  }
  const digest = await tokenHash(secret);
  const created = await env.DB.prepare(`
    INSERT INTO players (id, token_hash, nickname, balance, total_earned, state_json, save_version,
                         created_at, updated_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `).bind(id, digest, name, imported.balance, imported.totalEarned, JSON.stringify(imported.state),
    version, now, version ? now - 2000 : now, now).run();
  if (created.meta.changes) {
    await invalidateLeaderboard(request);
    return json({ id, token: id + '.' + secret, nickname: name, serverTime: now, version, progressEpoch: 0 }, 201);
  }

  // The ticket ID can be claimed only once. The same browser may retry a lost response.
  const existing = await env.DB.prepare('SELECT nickname, created_at, save_version, status, progress_epoch FROM players WHERE id = ? AND token_hash = ? AND deleted_at IS NULL')
    .bind(id, digest).first();
  if (!existing) throw new HttpError(409, 'prejoin_claimed');
  if (existing.status === 'blocked') throw new HttpError(403, 'blocked');
  return json({ id, token: id + '.' + secret, nickname: existing.nickname,
    serverTime: existing.progress_epoch ? now : existing.created_at,
    version: existing.save_version, progressEpoch: existing.progress_epoch });
}

async function limit(binding, key) {
  if (!(await binding.limit({ key })).success) throw new HttpError(429, 'rate_limit');
}

async function authorize(request, env, ip) {
  // D1 matches both the public id and the digest of the random bearer secret.
  const match = tokenPattern.exec((request.headers.get('Authorization') ?? '').replace(/^Bearer /i, ''));
  if (!match || !/^Bearer /i.test(request.headers.get('Authorization'))) throw new HttpError(401, 'token');
  await limit(env.AUTH_IP_LIMIT, ip);
  const player = await env.DB.prepare('SELECT ' + privateFields + ' FROM players WHERE id = ? AND token_hash = ? AND deleted_at IS NULL')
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
    progressEpoch: player.progress_epoch,
    serverTime: Date.now(),
    nicknameNeedsChange: player.nickname_review !== null,
  };
}

async function markSeen(db, player, now) {
  if (now - player.last_seen_at >= 86400000) {
    await db.prepare('UPDATE players SET last_seen_at = MAX(last_seen_at, ?) WHERE id = ?')
      .bind(now, player.id).run();
  }
}

async function rank(db, player) {
  if (player.status !== 'active' || player.nickname_review !== null) return null;
  const row = await db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM players WHERE ${visible} AND balance > ?)
      + (SELECT COUNT(*) FROM players WHERE ${visible} AND balance = ? AND created_at < ?)
      + (SELECT COUNT(*) FROM players WHERE ${visible} AND balance = ? AND created_at = ? AND id < ?)
      + 1 AS place
  `).bind(player.balance, player.balance, player.created_at, player.balance, player.created_at, player.id).first();
  return row.place;
}

async function rename(request, db, player, now) {
  const name = nickname((await body(request)).nickname);
  if (name === player.nickname && player.nickname_review === null) return json(view(player));
  const changed = await db.prepare(`
    UPDATE players
    SET nickname = ?, nickname_review = NULL, nickname_revision = nickname_revision + 1,
        nickname_changed_at = ?, last_seen_at = MAX(last_seen_at, ?)
    WHERE id = ? AND status != 'blocked' AND nickname_revision = ? AND nickname_changed_at <= ?
  `).bind(name, now, now, player.id, player.nickname_revision, now - day).run();
  if (!changed.meta.changes) {
    const latest = await db.prepare('SELECT ' + privateFields + ' FROM players WHERE id = ?').bind(player.id).first();
    if (!latest || latest.status === 'blocked') throw new HttpError(403, 'blocked');
    if (latest.nickname === name && latest.nickname_review === null) return json(view(latest));
    if (latest.nickname_changed_at > now - day) {
      return json({ error: 'nickname_cooldown', message: 'Ник можно менять раз в 24 часа.', retryAt: latest.nickname_changed_at + day }, 409);
    }
    throw new HttpError(409, 'changed');
  }
  await invalidateLeaderboard(request);
  return json({ ...view(player), nickname: name, nicknameNeedsChange: false });
}

async function reportNickname(request, db, reporter, now) {
  const { playerId, revision } = await body(request);
  if (typeof playerId !== 'string' || !uuid.test(playerId) || playerId === reporter.id ||
      !Number.isSafeInteger(revision) || revision < 0) throw new HttpError(400, 'nickname_report_invalid');
  const inserted = await db.prepare(`
    INSERT INTO nickname_reports (reporter_id, player_id, nickname_revision, nickname, reported_at)
    SELECT ?, id, nickname_revision, nickname, ? FROM players
    WHERE id = ? AND nickname_revision = ? AND ${visible}
      AND EXISTS (SELECT 1 FROM players WHERE id = ? AND status != 'blocked')
      AND (SELECT COUNT(*) FROM nickname_reports WHERE reporter_id = ? AND reported_at > ?) < 5
    ON CONFLICT (reporter_id, player_id, nickname_revision) DO NOTHING
  `).bind(reporter.id, now, playerId, revision, reporter.id, reporter.id, now - day).run();
  if (inserted.meta.changes) return json({ reported: true }, 201);

  const duplicate = await db.prepare(`
    SELECT 1 FROM nickname_reports WHERE reporter_id = ? AND player_id = ? AND nickname_revision = ?
  `).bind(reporter.id, playerId, revision).first();
  if (duplicate) return json({ reported: true });
  const current = await db.prepare(`
    SELECT 1 FROM players WHERE id = ? AND nickname_revision = ? AND ${visible}
  `).bind(playerId, revision).first();
  if (!current) throw new HttpError(409, 'nickname_report_stale');
  throw new HttpError(429, 'nickname_report_limit');
}

async function logProgress(db, id, now, reason) {
  await db.prepare('INSERT OR IGNORE INTO suspicious_progress (player_id, minute, reason) VALUES (?, ?, ?)')
    .bind(id, Math.floor(now / 60000), reason).run();
}

function resetReply(player) {
  return json({ error: 'progress_reset', progressEpoch: player.progress_epoch, version: player.save_version, serverTime: Date.now() }, 409);
}

async function synchronize(request, env, player, now, context) {
  const { base, events, progressEpoch = 0 } = await body(request);
  if (!Number.isSafeInteger(base) || base < 0 || !Array.isArray(events) ||
      !Number.isSafeInteger(progressEpoch) || progressEpoch < 0 ||
      events.length < 1 || events.length > maxEvents || !Number.isSafeInteger(base + events.length)) {
    throw new HttpError(400, 'progress');
  }
  if (progressEpoch !== player.progress_epoch) return resetReply(player);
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
      AND progress_epoch = ? AND deleted_at IS NULL
  `).bind(result.balance, result.totalEarned, JSON.stringify(result.state), version, now, now,
    player.id, base, player.state_json, progressEpoch).run();
  if (!update.meta.changes) {
    const latest = await env.DB.prepare('SELECT save_version, status, progress_epoch FROM players WHERE id = ? AND deleted_at IS NULL')
      .bind(player.id).first();
    if (!latest || latest.status === 'blocked') throw new HttpError(403, 'blocked');
    if (latest.progress_epoch !== progressEpoch) return resetReply(latest);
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
    case 'POST /api/prejoin': {
      await limit(env.PREJOIN_LIMIT, ip);
      const ticket = await makeTicket(env.PREJOIN_SIGNING_KEY, now);
      if (!ticket) throw new HttpError(503, 'prejoin_unavailable');
      return json(ticket, 201);
    }
    case 'POST /api/players': {
      await limit(env.CREATE_LIMIT, ip);
      return register(request, env, now);
    }
    case 'GET /api/leaderboard': {
      const cache = globalThis.caches?.default;
      const key = leaderboardCacheKey(request);
      const saved = await cache?.match(key);
      if (saved) return saved;
      const { results } = await env.DB.prepare(`
        SELECT ${publicFields}, nickname_revision AS nicknameRevision FROM players WHERE ${visible}
        ORDER BY balance DESC, created_at, id LIMIT 100
      `).all();
      const response = json({ players: results.map((player, index) => ({ ...player, place: index + 1 })) });
      response.headers.set('Cache-Control', 'public, max-age=15');
      if (cache) context.waitUntil(cache.put(key, response.clone()).catch(console.error));
      return response;
    }
    case 'GET /api/players/me': {
      const player = await authorize(request, env, ip);
      await markSeen(env.DB, player, now);
      return json(view(player));
    }
    case 'PATCH /api/players/me':
      return rename(request, env.DB, await authorize(request, env, ip), now);
    case 'POST /api/nickname-reports':
      await limit(env.NICKNAME_REPORT_LIMIT, ip);
      return reportNickname(request, env.DB, await authorize(request, env, ip), now);
    case 'GET /api/leaderboard/me': {
      const player = await authorize(request, env, ip);
      await markSeen(env.DB, player, now);
      return json({ ...view(player), place: await rank(env.DB, player) });
    }
    case 'POST /api/progress/sync':
      return synchronize(request, env, await authorize(request, env, ip), now, context);
    default:
      throw new HttpError(404, 'not_found');
  }
}

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const isHttps = url.protocol === 'https:';
    const isLocal = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!isHttps && !isLocal) return json({ error: 'https_required' }, 426);
    const origin = request.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').map(entry => entry.trim());
    let response;
    try {
      if (origin && !allowed.includes(origin)) throw new HttpError(403, 'origin');
      response = request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await route(request, env, context);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      response = error instanceof HttpError
        ? json({ error: error.message, message: nicknameMessages[error.message] }, error.status)
        : json({ error: 'unavailable' }, 503);
      if (response.status === 429 && error.message !== 'nickname_report_limit') response.headers.set('Retry-After', '5');
    }
    // Cached responses may have immutable headers and are shared across allowed origins.
    const headers = new Headers(response.headers);
    headers.append('Vary', 'Origin');
    headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Content-Type-Options', 'nosniff');
    if (isHttps) headers.set('Strict-Transport-Security', 'max-age=31536000');
    if (origin && allowed.includes(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      headers.set('Access-Control-Max-Age', '86400');
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
