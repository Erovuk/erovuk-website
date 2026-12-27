import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import admin from '../src/admin.mjs';

const origin = 'https://admin.example.test';
const key = 'a'.repeat(64);
const fixtureId = '00000000-0000-0000-0000-000000000001';
const schema = readFileSync(new URL('../migrations/0001_leaderboard.sql', import.meta.url), 'utf8');
const moderation = readFileSync(new URL('../migrations/0002_nickname_moderation.sql', import.meta.url), 'utf8');
const sessions = readFileSync(new URL('../migrations/0003_admin_sessions.sql', import.meta.url), 'utf8');

async function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  sqlite.exec(moderation);
  sqlite.exec(sessions);
  sqlite.prepare(`
    INSERT INTO players (id, token_hash, nickname, balance, total_earned, state_json, created_at, updated_at, last_seen_at)
    VALUES (?, 'private-hash', '<Игрок>', 100, 120, '{}', 0, 0, 0)
  `).run(fixtureId);
  const env = {
    ADMIN_ORIGIN: origin,
    ADMIN_KEY_HASH: Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).toString('hex'),
    ADMIN_SESSION_KEY: 'b'.repeat(64),
    LOGIN_LIMIT: { limit: async () => ({ success: true }) },
    DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return {
          bind(...args) {
            return {
              first: async () => statement.get(...args) ?? null,
              all: async () => ({ results: statement.all(...args) }),
              run: async () => ({ meta: statement.run(...args) }),
            };
          },
        };
      },
      batch: async statements => Promise.all(statements.map(statement => statement.run())),
    },
  };
  return {
    env,
    request: (path, init) => admin.fetch(new Request(origin + path, init), env),
    status: () => sqlite.prepare('SELECT status FROM players WHERE id=?').get(fixtureId).status,
    player: () => sqlite.prepare('SELECT nickname, nickname_revision, balance, total_earned FROM players WHERE id=?').get(fixtureId),
    log: () => sqlite.prepare('SELECT action, actor FROM moderation_log ORDER BY id').all(),
    close: () => sqlite.close(),
  };
}

function post(body, cookie, requestOrigin = origin) {
  return {
    method: 'POST',
    headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams(body),
  };
}

test('admin requires the owner key before showing players or accepting moderation', async t => {
  const db = await fixture();
  t.after(db.close);
  const initial = await db.request('/');
  assert.match(await initial.text(), /Ключ доступа/);
  const badLogin = await db.request('/login', post({ key: 'c'.repeat(64) }));
  assert.equal(badLogin.status, 401);
  assert.equal(badLogin.headers.has('Set-Cookie'), false);
  assert.equal((await db.request('/players/' + fixtureId + '/hide', post({}))).status, 403);
  assert.equal(db.status(), 'active');

  const login = await db.request('/login', post({ key }));
  assert.equal(login.status, 303);
  const cookie = login.headers.get('Set-Cookie');
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  const session = cookie.split(';')[0];
  const forged = session.replace(/[a-f0-9]$/, char => char === 'f' ? 'e' : 'f');
  assert.equal((await db.request('/players/' + fixtureId + '/hide', post({}, forged))).status, 403);
  assert.equal((await db.request('/players/' + fixtureId + '/hide', post({}, session, 'https://other.example'))).status, 403);
  assert.equal(db.status(), 'active');

  const authenticated = await db.request('/', { headers: { Cookie: session } });
  const html = await authenticated.text();
  assert.match(html, /&lt;Игрок&gt;/);
  assert.doesNotMatch(html, /private-hash/);
  assert.equal(authenticated.headers.get('Cache-Control'), 'no-store');
  assert.equal(authenticated.headers.get('X-Frame-Options'), 'DENY');
  assert.match(authenticated.headers.get('Strict-Transport-Security'), /max-age=31536000/);

  const hidden = await db.request('/players/' + fixtureId + '/hide?q=' + fixtureId, post({}, session));
  assert.equal(hidden.status, 303);
  assert.match(hidden.headers.get('Location'), /notice=hidden/);
  assert.equal(db.status(), 'hidden');
  assert.equal((await db.request('/players/' + fixtureId + '/restore', post({}, session))).status, 303);
  assert.equal(db.status(), 'active');
  assert.match((await db.request('/players/' + fixtureId + '/rename', post({ nickname: 'аdm1n' }, session))).headers.get('Location'), /nickname_reserved/);
  assert.equal(db.player().nickname, '<Игрок>');
  assert.match((await db.request('/players/' + fixtureId + '/rename', post({ nickname: 'Новый ник' }, session))).headers.get('Location'), /renamed/);
  assert.deepEqual({ ...db.player() }, { nickname: 'Новый ник', nickname_revision: 1, balance: 100, total_earned: 120 });
  assert.match((await db.request('/players/' + fixtureId + '/block', post({}, session))).headers.get('Location'), /blocked/);
  assert.equal(db.status(), 'blocked');
  assert.deepEqual(db.log().map(row => [row.action, row.actor]), [['hide', 'admin'], ['restore', 'admin'], ['rename', 'admin'], ['block', 'admin']]);
  assert.match(await (await db.request('/journal', { headers: { Cookie: session } })).text(), /Журнал модерации/);
  assert.match((await db.request('/logout', post({}, session))).headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await db.request('/journal', { headers: { Cookie: session } })).status, 403);
});

test('missing credentials disable the admin', async t => {
  const db = await fixture();
  t.after(db.close);
  delete db.env.ADMIN_SESSION_KEY;
  assert.equal((await db.request('/')).status, 503);
});
