const encoder = new TextEncoder();
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const ticketPattern = new RegExp('^(' + uuid + ')\\.([0-9]{13})\\.([0-9a-f]{64})$');
export const secretPattern = /^[0-9a-f]{64}$/;
export const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');

function fromHex(value) {
  return Uint8Array.from(value.match(/.{2}/g), byte => Number.parseInt(byte, 16));
}

function signingKey(secret) {
  if (!secretPattern.test(secret ?? '')) return null;
  return crypto.subtle.importKey('raw', fromHex(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function ticketMessage(id, time) {
  return encoder.encode('masya-pre-registration:' + id + '.' + time);
}

export async function makeTicket(secret, now) {
  const key = await signingKey(secret);
  if (!key) return null;
  const id = crypto.randomUUID();
  const signature = await crypto.subtle.sign('HMAC', key, ticketMessage(id, now));
  return { ticket: id + '.' + now + '.' + hex(signature), serverTime: now };
}

export async function readTicket(secret, ticket, now) {
  const match = typeof ticket === 'string' && ticketPattern.exec(ticket);
  if (!match || Number(match[2]) > now) return null;
  const key = await signingKey(secret);
  if (!key) return null;
  const [, id, time, signature] = match;
  const verified = await crypto.subtle.verify('HMAC', key, fromHex(signature), ticketMessage(id, time));
  return verified ? { id, startedAt: Number(time) } : null;
}
