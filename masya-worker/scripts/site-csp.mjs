import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const check = process.argv.includes('--check');
const root = new URL('../../', import.meta.url);

export function applySitePolicy(html, demo) {
  const sources = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const hashes = [...new Set(sources.filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes))
    .map(([, , source]) => "'sha256-" + createHash('sha256').update(source.replace(/\r\n?/g, '\n')).digest('base64') + "'"))];
  const directives = [
    "default-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    "script-src-attr 'none'",
    demo ? ["script-src 'self'", ...hashes].join(' ') : "script-src 'none'",
    demo ? "style-src 'self' 'unsafe-inline'" : "style-src 'unsafe-inline'",
  ];
  if (demo) {
    directives.push(
      "img-src 'self' data: https://cdn-image.zvuk.com",
      "media-src 'self' blob:",
      "connect-src 'self' https://masya-leaderboard.masya-worker.workers.dev https://masya-leaderboard-test.masya-worker.workers.dev http://127.0.0.1:8787",
    );
  }
  const policy = '<meta http-equiv="Content-Security-Policy" content="' + directives.join('; ') + '">';
  const charset = /<meta charset="utf-8">/i;
  if (!charset.test(html)) throw new Error('Missing UTF-8 declaration');
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/i, '')
    .replace(charset, value => value + policy);
}

for (const name of ['index.html', 'demo/index.html']) {
  const file = new URL(name, root);
  const html = readFileSync(file, 'utf8');
  const updated = applySitePolicy(html, name.startsWith('demo/'));
  if (updated === html) continue;
  if (check) {
    console.error(name + ' has an out-of-date Content Security Policy.');
    process.exitCode = 1;
  } else {
    writeFileSync(file, updated);
  }
}
