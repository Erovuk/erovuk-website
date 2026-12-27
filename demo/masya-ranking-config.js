const masyaProductionOrigins = ['https://erovuk.ru', 'https://www.erovuk.ru'];
const masyaCloudPreviewOrigins = [
  'http://127.0.0.1:8081',
  'http://localhost:8081',
  'https://erovuk.github.io',
];
globalThis.MASYA_API_URL = '';
if (masyaProductionOrigins.includes(location.origin)) {
  globalThis.MASYA_API_URL = 'https://masya-leaderboard.masya-worker.workers.dev';
} else if (masyaCloudPreviewOrigins.includes(location.origin)) {
  globalThis.MASYA_API_URL = 'https://masya-leaderboard-test.masya-worker.workers.dev';
}
