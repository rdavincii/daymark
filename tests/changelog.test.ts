import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, CHANGELOG } from '@/lib/changelog';
import { QUOTES, quoteFor } from '@/lib/quotes';

describe('release info', () => {
  it('changelog top entry matches package.json', () => {
    expect(APP_VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);
    expect(new Set(CHANGELOG.map(r => r.version)).size).toBe(CHANGELOG.length);
  });
});
describe('daily quote', () => {
  it('is stable within a day, varies across days, and has no duplicates', () => {
    expect(quoteFor('2026-11-03')).toBe(quoteFor('2026-11-03'));
    expect(quoteFor('2026-11-03')).not.toBe(quoteFor('2026-11-04'));
    expect(new Set(QUOTES).size).toBe(QUOTES.length);
    expect(QUOTES.every(q => q.length > 10 && q.length < 90)).toBe(true);
  });
});
