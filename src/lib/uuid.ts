/**
 * IDs.
 *  - uuid():  random v4 id for records that can exist many times (journal entries, plans).
 *  - uuid5(): DETERMINISTIC v5 id derived from a name. Used for "one per day" records
 *    (a habit's completion for a date, the gratitude entry for a date, ...). Two devices
 *    that create the same day's record while offline compute the SAME id, so when they
 *    sync the database sees one record instead of a duplicate.
 *
 * uuid5 needs SHA-1. crypto.subtle is async and unavailable on insecure origins, so a
 * small synchronous SHA-1 is included (checked against the RFC 4122 test vector in tests).
 */
export function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined') crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  return bytesToUuid(b);
}

function bytesToUuid(b: Uint8Array): string {
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function uuidToBytes(u: string): Uint8Array {
  const hex = u.replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function sha1(data: Uint8Array): Uint8Array {
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const bitLen = data.length * 8;
  const padLen = ((data.length + 8) >> 6) * 64 + 64; // room for 0x80 + length, multiple of 64
  const buf = new Uint8Array(padLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 2 ** 32));
  dv.setUint32(padLen - 4, bitLen >>> 0);
  const w = new Array<number>(80);
  for (let i = 0; i < padLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
    for (let t = 16; t < 80; t++) w[t] = rotl(w[t - 3]! ^ w[t - 8]! ^ w[t - 14]! ^ w[t - 16]!, 1);
    let [a, b, c, d, e] = h as [number, number, number, number, number];
    for (let t = 0; t < 80; t++) {
      let f: number, k: number;
      if (t < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (t < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (t < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const tmp = (rotl(a, 5) + f + e + k + w[t]!) >>> 0;
      e = d; d = c; c = rotl(b, 30) >>> 0; b = a; a = tmp;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0; h[4] = (h[4]! + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const odv = new DataView(out.buffer);
  h.forEach((v, i) => odv.setUint32(i * 4, v));
  return out;
}

/** RFC 4122 version-5 UUID of `name` within `namespace`. */
export function uuid5(name: string, namespace: string): string {
  const ns = uuidToBytes(namespace);
  const nm = new TextEncoder().encode(name);
  const input = new Uint8Array(ns.length + nm.length);
  input.set(ns);
  input.set(nm, ns.length);
  const hash = sha1(input).slice(0, 16);
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  return bytesToUuid(hash);
}

/** Daymark's own namespace (a fixed random UUID). */
export const DAYMARK_NS = '6f1c5a0e-8f3b-4d6e-9a47-2c1d7b5e90aa';

/** Stable id for a "natural key" record, scoped to the user so ids never collide across accounts. */
export function stableId(userId: string, ...key: string[]): string {
  return uuid5([userId, ...key].join('|'), DAYMARK_NS);
}
