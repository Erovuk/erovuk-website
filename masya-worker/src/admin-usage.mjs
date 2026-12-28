const dailyFreeLimit = 100_000;
const query = `query DailyWorkersUsage($account: string!, $start: Time!, $end: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      workersInvocationsAdaptive(limit: 1, filter: { datetime_geq: $start, datetime_lt: $end }) {
        sum { requests }
      }
    }
  }
}`;

export async function readWorkersUsage(env) {
  const account = env.CF_ANALYTICS_ACCOUNT_ID;
  const token = env.CF_ANALYTICS_TOKEN;
  if (!account || !token) return { status: 'unconfigured' };

  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  try {
    const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { account, start: start.toISOString(), end: now.toISOString() } }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return { status: 'unavailable' };
    const result = await response.json();
    const rows = result.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive;
    if (result.errors?.length || !Array.isArray(rows) || rows.length > 1) return { status: 'unavailable' };
    const used = rows.length ? rows[0]?.sum?.requests : 0;
    if (!Number.isSafeInteger(used) || used < 0) return { status: 'unavailable' };
    return { status: 'ok', used, remaining: Math.max(0, dailyFreeLimit - used), updatedAt: now.toISOString() };
  } catch {
    return { status: 'unavailable' };
  }
}
