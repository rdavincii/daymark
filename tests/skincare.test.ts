import { describe, expect, it } from 'vitest';
import { DEFAULT_SKINCARE, nightActive, nextExperience, parseSkincare, pausedNow, retinolNights, routine, suggestions, weekRotation, type SkincareConfig } from '@/lib/skincare';

const c = (p: Partial<SkincareConfig> = {}): SkincareConfig => ({ ...DEFAULT_SKINCARE, ...p });

describe('skincare rotation', () => {
  it('sets retinol nights by experience and caps sensitive skin at 2', () => {
    expect([retinolNights(c()), retinolNights(c({ experience: 'some' })), retinolNights(c({ experience: 'regular' }))]).toEqual([2, 3, 4]);
    expect(retinolNights(c({ experience: 'regular', skin: 'sensitive' }))).toBe(2);
  });
  it('alternates retinol and niacinamide nights, never retinol in the morning', () => {
    const w = weekRotation(c({ experience: 'some' }));
    expect(w.filter(d => d.pm === 'retinol').map(d => d.weekday)).toEqual([1, 3, 5]);
    expect(w.filter(d => d.pm === 'niacinamide')).toHaveLength(4);
    expect(w.every(d => d.am !== ('retinol' as string))).toBe(true);
    expect(w.every(d => d.am === 'vitamin_c')).toBe(true);
  });
  it('gives every routine its cleanse, sunscreen in the day only, and pauses retinol on request', () => {
    expect(routine('am', 2, c()).map(s => s.key)).toEqual(['cleanse', 'vitamin_c', 'moisturise', 'spf']);
    expect(routine('pm', 1, c()).map(s => s.key)).toEqual(['cleanse', 'retinol', 'moisturise']);
    expect(nightActive(1, c(), true)).toBe('niacinamide');
    expect(routine('am', 2, c({ skin: 'sensitive' })).map(s => s.key)).toContain('niacinamide');   // vitamin C rests on alternate mornings
  });
  it('reads saved config defensively', () => {
    expect(parseSkincare(undefined)).toMatchObject({ skin: 'normal', experience: 'new', configured: false });
    expect(parseSkincare({ skin: 'dry', experience: 'some', since: '2026-11-01' })).toMatchObject({ skin: 'dry', experience: 'some', since: '2026-11-01', configured: true });
    expect(parseSkincare({ skin: 'nope', since: 'x' })).toMatchObject({ skin: 'normal', since: null, configured: false });
  });
  it('pauses on irritation, then suggests a step up only after four calm weeks', () => {
    expect(pausedNow(['2026-11-24'], '2026-11-25')).toBe(true);
    expect(pausedNow(['2026-11-10'], '2026-11-25')).toBe(false);
    expect(suggestions(c(), { today: '2026-11-25', irritated: ['2026-11-24'], pmDone28: 0 })[0]!.id).toBe('paused');
    const base = c({ since: '2026-10-20' });
    const up = suggestions(base, { today: '2026-11-25', irritated: [], pmDone28: 12 });
    expect(up.find(s => s.id === 'step_up')).toMatchObject({ action: 'step_up' });
    expect(suggestions(base, { today: '2026-11-25', irritated: [], pmDone28: 3 }).some(s => s.id === 'step_up')).toBe(false);   // not consistent enough
    expect(suggestions(c({ since: '2026-11-20' }), { today: '2026-11-25', irritated: [], pmDone28: 12 }).find(s => s.id === 'wait')).toBeTruthy();
    expect(nextExperience(c({ skin: 'sensitive' }))).toBeNull();
  });
  it('always carries sunscreen and pregnancy safety advice', () => {
    const ids = suggestions(c(), { today: '2026-11-25', irritated: [], pmDone28: 0 }).map(s => s.id);
    expect(ids).toEqual(expect.arrayContaining(['spf', 'safety']));
  });
});
