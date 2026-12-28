import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { moderateNickname } from '../src/nickname.mjs';
import worker from '../src/index.mjs';

test('public Worker refuses remote plaintext before routing and advertises HSTS on HTTPS', async t => {
  const plaintext = await worker.fetch(new Request('http://api.example.test/api/health'), {}, {});
  assert.equal(plaintext.status, 426);
  const { api } = await fixture(t);
  const response = await api('health', 'GET');
  assert.equal(response.status, 200);
  assert.equal(response.hsts, 'max-age=31536000');
});

test('normal names survive moderation without matching fragments inside surnames', () => {
  for (const name of ['Анна-2024', 'Иван Иванов', 'Кассандра', 'Хохлов', 'Scunthorpe', 'Dick Grayson',
    'Маша_RU', 'José-7', 'Игрок_42', 'Nadia Petrova', 'R2_D2', 'Adminov', '12']) {
    assert.deepEqual(moderateNickname(name), { nickname: name });
  }
  assert.deepEqual(moderateNickname('  Анна  Мария '), { nickname: 'Анна Мария' });
  assert.equal(moderateNickname('я').error, 'nickname');
  assert.equal(moderateNickname('а'.repeat(25)).error, 'nickname');
  assert.equal(moderateNickname('а'.repeat(24)).nickname.length, 24);
});

test('rejects links, invites, ads, contacts, HTML and invisible Unicode', () => {
  for (const name of ['site.ru', 'example dot com', 'пример точка рф', 'https://x.ru', 'Discord GG Cat', 'd i s c o r d g g',
    'Telegram cat', 't me cat', 'me@example.org', '8 999 123 45 67', 'Промо код', 'Продам аккаунт', 'for sale']) {
    assert.equal(moderateNickname(name).error, 'nickname_contact', name);
  }
  for (const name of ['Ма\u200bся', 'Ма\u202eся', 'Ма\u00adся', 'Ма\u034fся', 'Ма\uFE0Fся', 'М\nася']) {
    assert.equal(moderateNickname(name).error, 'nickname_invisible', name);
  }
  for (const name of ['<iframe>', 'Мася🐾', 'Иван.Петров', 'Иван\u00a0Петров', 'Νίκος', '--_']) {
    assert.equal(moderateNickname(name).error, 'nickname', name);
  }
});

test('recognizes reserved names and common abuse evasion', () => {
  for (const name of ['Erovuk', 'Admin', 'Administrator', 'Moderator', 'Admln', 'M o d e r a t o r', 'еrоvuк', 'аdm1n_22',
    '4_d_m_1_n', 'officialadmin', 'Аdministratоr', 'а д м и н']) {
    assert.equal(moderateNickname(name).error, 'nickname_reserved', name);
  }
  for (const name of ['долбоёб', 'dolboyob', 'сyкa', 'пuздa', 'п13д4', 'pиzдa', '4мo', 'B L Y A T',
    'f u c k', 'f_u-c_k', 'fuсk', 'xXfuckXx', 'd1ckhead', 'N1gg3r_42', 'wh1te p0wer', 'п и д о р', 'p_i_d_o_r_a_s']) {
    assert.equal(moderateNickname(name).error, 'nickname_language', name);
  }
});

async function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const name of ['0001_leaderboard', '0002_nickname_moderation', '0004_profile_cleanup']) {
    sqlite.exec(readFileSync(new URL('../migrations/' + name + '.sql', import.meta.url), 'utf8'));
  }
  const limiter = { limit: async () => ({ success: true }) };
  const env = {
    ALLOWED_ORIGINS: 'https://example.test', API_LIMIT: limiter, CREATE_LIMIT: limiter,
    PLAYER_LIMIT: limiter, AUTH_IP_LIMIT: limiter, NICKNAME_REPORT_LIMIT: limiter, PREJOIN_LIMIT: limiter,
    PREJOIN_SIGNING_KEY: '7'.repeat(64),
    DB: { prepare(sql) {
      const statement = sqlite.prepare(sql);
      const operations = (...args) => ({
        first: async () => statement.get(...args) ?? null,
        all: async () => ({ results: statement.all(...args) }),
        run: async () => ({ meta: statement.run(...args) }),
      });
      return { ...operations(), bind: operations };
    } },
  };
  const api = async (path, method, data, token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await worker.fetch(new Request('https://api.example.test/api/' + path,
      { method, headers, body: data && JSON.stringify(data) }), env, { waitUntil() {} });
    return { status: response.status, hsts: response.headers.get('Strict-Transport-Security'), ...(await response.json()) };
  };
  return { api, sqlite, join: nickname => api('players', 'POST', { nickname }) };
}

test('a guest result is checked on signup, spent once, and survives a lost signup response', async t => {
  const { api, sqlite } = await fixture(t);
  const guest = await api('prejoin', 'POST');
  assert.equal(guest.status, 201);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM players').get().n, 0);

  const history = {
    ticket: guest.ticket, claimKey: 'b'.repeat(64),
    events: [[guest.serverTime, 'c', 10], [guest.serverTime, 'b', 0, 0], [guest.serverTime, 'c', 2]],
  };
  const signup = { nickname: 'Рыжий Кот', coins: 987_654, history };
  const rejected = await api('players', 'POST', { ...signup, history: { ...history, ticket: 'invalid' } });
  assert.equal(rejected.status, 422);
  const outsideWindow = await api('players', 'POST', { ...signup,
    history: { ...history, events: [[guest.serverTime - 3000, 'c', 20]] } });
  assert.equal(outsideWindow.status, 422);

  const created = await api('players', 'POST', signup);
  assert.equal(created.status, 201);
  assert.equal(created.version, 3);
  const me = await api('leaderboard/me', 'GET', null, created.token);
  assert.equal(me.balance, 6);
  assert.equal(me.totalEarned, 14);
  const again = await api('players', 'POST', signup);
  assert.equal(again.status, 200);
  assert.equal(again.token, created.token);
  const reused = await api('players', 'POST', { ...signup, history: { ...history, claimKey: 'c'.repeat(64) } });
  assert.equal(reused.status, 409);

  const next = await api('progress/sync', 'POST', { base: 3, events: [[guest.serverTime + 1, 'c', 1]] }, created.token);
  assert.equal(next.version, 4);
  assert.equal((await api('leaderboard/me', 'GET', null, created.token)).balance, 8);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM players').get().n, 1);
});

test('the leaderboard sorts wallets after purchases and includes passive earnings', async t => {
  const { api, join } = await fixture(t);
  const saver = await join('Тихий Хвостик');
  const buyer = await join('Снежный Тигр');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const sync = (player, base, events) => api('progress/sync', 'POST', { base, events }, player.token);

  await sync(saver, 0, [[now, 'c', 4]]);
  const start = now;
  now += 1000;
  assert.equal((await sync(buyer, 0, [[start, 'c', 20], [now, 'c', 10], [now, 'b', 1, 0]])).version, 3);
  let board = (await api('leaderboard', 'GET')).players;
  assert.deepEqual(board.map(row => [row.id, row.balance]), [[saver.id, 4], [buyer.id, 0]]);
  assert.equal((await api('players/me', 'GET', null, buyer.token)).totalEarned, 30);

  now += 6000;
  assert.equal((await sync(buyer, 3, [[now, 'p']])).version, 4);
  board = (await api('leaderboard', 'GET')).players;
  assert.deepEqual(board.map(row => [row.id, row.balance]), [[buyer.id, 6], [saver.id, 4]]);
});

test('old progress batches cannot restore a reset wallet or a removed player', async t => {
  const { api, join, sqlite } = await fixture(t);
  const player = await join('Тестовый Мурчик');
  const submit = (epoch, base, at, clicks) => api('progress/sync', 'POST',
    { base, progressEpoch: epoch, events: [[at, 'c', clicks]] }, player.token);
  assert.equal((await submit(0, 0, player.serverTime, 10)).version, 1);

  const resetAt = Date.now();
  const { state_json } = sqlite.prepare('SELECT state_json FROM players WHERE id=?').get(player.id);
  const blank = { ...JSON.parse(state_json), at: resetAt, balance: 0, earned: 0 };
  sqlite.prepare('UPDATE players SET balance=0, total_earned=0, state_json=?, save_version=0, progress_epoch=1 WHERE id=?')
    .run(JSON.stringify(blank), player.id);
  const outOfDate = await submit(0, 1, resetAt, 20);
  assert.equal(outOfDate.error, 'progress_reset');
  assert.equal(outOfDate.progressEpoch, 1);
  assert.equal(outOfDate.version, 0);
  assert.equal((await api('players/me', 'GET', null, player.token)).balance, 0);
  assert.equal((await submit(1, 0, outOfDate.serverTime, 2)).version, 1);
  assert.equal((await api('players/me', 'GET', null, player.token)).balance, 2);

  sqlite.prepare("UPDATE players SET status='blocked', deleted_at=? WHERE id=?").run(Date.now(), player.id);
  assert.equal((await submit(1, 1, Date.now(), 3)).status, 401);
  assert.deepEqual((await api('leaderboard', 'GET')).players, []);
});

test('quarantine keeps balance and progress, blocks publication and clears after a valid rename', async t => {
  const { api, sqlite, join } = await fixture(t);
  const created = await join('Имя кота');
  assert.equal((await join('Admin')).error, 'nickname_reserved');
  sqlite.prepare('UPDATE players SET balance=43, total_earned=92, save_version=21, nickname_review=? WHERE id=?')
    .run('nickname_language', created.id);
  const board = await api('leaderboard', 'GET');
  assert.equal(board.players.length, 0);
  assert.equal((await api('leaderboard/me', 'GET', null, created.token)).nicknameNeedsChange, true);

  const invalid = await api('players/me', 'PATCH', { nickname: 'e x a m p l e.com' }, created.token);
  assert.equal(invalid.error, 'nickname_contact');
  assert.match(invalid.message, /ссылки/);
  const responses = await Promise.all(['Рыжий кот', 'Котик_17'].map(nickname =>
    api('players/me', 'PATCH', { nickname }, created.token)));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  assert.equal(responses.find(response => response.status === 409).error, 'nickname_cooldown');
  const me = await api('leaderboard/me', 'GET', null, created.token);
  assert.equal(me.place, 1);
  assert.equal(me.balance, 43);
  assert.equal(me.totalEarned, 92);
  assert.equal(me.version, 21);
  assert.equal(me.nicknameNeedsChange, false);
  assert.deepEqual(sqlite.prepare('SELECT action, actor FROM moderation_log ORDER BY id').all().map(row => [row.action, row.actor]),
    [['quarantine', 'audit'], ['rename', 'player']]);
  sqlite.prepare('UPDATE players SET nickname_changed_at=? WHERE id=?').run(Date.now() - 86400_001, created.id);
  assert.equal((await api('players/me', 'PATCH', { nickname: 'Кот Тишка' }, created.token)).status, 200);
});

test('requires authentication, deduplicates complaints and caps concurrent submissions', async t => {
  const { api, sqlite, join } = await fixture(t);
  const reporter = await join('Рыжий Барс');
  const targets = await Promise.all(Array.from({ length: 7 }, (_, i) => join('Игрок ' + i)));
  const report = (target, revision = 0, token = reporter.token) =>
    api('nickname-reports', 'POST', { playerId: target.id, revision }, token);

  assert.equal((await report(targets[0], 0, '')).status, 401);
  assert.equal((await report(reporter)).error, 'nickname_report_invalid');
  assert.equal((await report(targets[0], 1)).error, 'nickname_report_stale');
  const repeated = await Promise.all([report(targets[0]), report(targets[0])]);
  assert.deepEqual(repeated.map(response => response.status).sort(), [200, 201]);

  const wave = await Promise.all(targets.slice(1).map(target => report(target)));
  assert.equal(wave.filter(response => response.status === 201).length, 4);
  assert.equal(wave.filter(response => response.error === 'nickname_report_limit').length, 2);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM nickname_reports').get().n, 5);
  assert.equal((await api('leaderboard', 'GET')).players.length, 8);
  assert.equal((await api('players/me', 'PATCH', { nickname: 'Рыжая Соня' }, targets[0].token)).status, 200);
  sqlite.prepare('UPDATE nickname_reports SET reported_at=?').run(Date.now() - 86400_001);
  assert.equal((await report(targets[0], 1)).status, 201);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM nickname_reports').get().n, 6);
});
