import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.mjs';

const url = process.env.MASYA_TEST_API;
async function api(path, { method = 'GET', token, data, origin = 'http://127.0.0.1:8080' } = {}) {
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch(url + '/api/' + path, { method, headers, body: data && JSON.stringify(data) });
  return { status: response.status, headers: response.headers, ...(await response.json()) };
}

test('live Worker and local D1 handle identity, rank, tampering and replays', { skip: !url }, async () => {
  assert.equal((await api('health')).ok, true);
  assert.equal((await api('health', { origin: 'https://unauthorized.example' })).status, 403);
  const allowed = await api('health');
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8080');
  const join = nickname => api('players', { method: 'POST', data: { nickname } });
  assert.equal((await join('<img src=x>')).error, 'nickname');
  assert.equal((await join('аdmin')).error, 'nickname_reserved');
  const first = await join('Мяу Alpha');
  const second = await join('Мяу Beta');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal((await api('players/me', { token: first.token })).balance, 0);
  assert.equal((await api('players/me', { token: first.id + '.' + second.token.split('.')[1] })).status, 401);
  assert.equal((await api('players/me', { method: 'PATCH', data: { nickname: 'Чужой' } })).status, 401);
  assert.equal((await api('players/me', { method: 'PATCH', token: first.token, data: { nickname: 'Кот 42' } })).nickname, 'Кот 42');

  const sync = (base, events) => api('progress/sync', {
    method: 'POST', token: first.token, data: { base, events, balance: 1e12, id: second.id },
  });
  assert.equal((await sync(0, [[first.serverTime, 'balance', 1e12]])).status, 422);
  const events = [[first.serverTime, 'c', 10], [first.serverTime, 'b', 0, 0], [first.serverTime, 'c', 1]];
  const results = await Promise.all([sync(0, events), sync(0, events)]);
  for (const result of results) assert.equal(result.version, 3);
  assert.equal((await sync(0, events)).version, 3);
  assert.equal((await sync(4, events)).status, 409);
  const me = await api('leaderboard/me', { token: first.token });
  assert.equal(me.balance, 4);
  assert.equal(me.totalEarned, 12);
  assert.ok(me.place > 0);
  assert.equal((await api('leaderboard/me', { token: second.token })).balance, 0);

  const board = await api('leaderboard');
  assert.ok(board.players.length <= 100);
  for (const row of board.players) assert.deepEqual(Object.keys(row).sort(), ['balance', 'id', 'nickname', 'nicknameRevision', 'place']);
  assert.ok(board.players.every((row, i) => row.place === i + 1 &&
    (!i || row.balance <= board.players[i - 1].balance)));
});

test('rejects throttled authorization before reading the player database', async () => {
  const request = new Request('https://api.example.test/api/leaderboard/me', {
    headers: {
      Authorization: 'Bearer 11111111-1111-1111-1111-111111111111.' + '0'.repeat(64),
      'CF-Connecting-IP': '192.0.2.1',
    },
  });
  const env = {
    ALLOWED_ORIGINS: 'https://example.test',
    API_LIMIT: { limit: async () => ({ success: true }) },
    AUTH_IP_LIMIT: { limit: async ({ key }) => ({ success: key !== '192.0.2.1' }) },
    DB: { prepare: () => assert.fail('A throttled request must not query D1') },
  };
  const response = await worker.fetch(request, env, {});
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '5');
});
