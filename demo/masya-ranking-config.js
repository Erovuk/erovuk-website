// Use the cloud test DB only on the dedicated preview origins.
const masyaCloudPreviewOrigins = [
  'http://127.0.0.1:8081',
  'http://localhost:8081',
  'https://erovuk.github.io',
];
globalThis.MASYA_API_URL = masyaCloudPreviewOrigins.includes(location.origin)
  ? 'https://masya-leaderboard-test.masya-worker.workers.dev'
  : '';
