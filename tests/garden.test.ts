import { describe, expect, it } from 'vitest';
import { growth, speciesFor, SPECIES } from '@/lib/garden';

describe('habit garden', () => {
  it('grows through the stages as days are done', () => {
    expect(growth(0)).toMatchObject({ stage: 0, name: 'Seed', toNext: 1 });
    expect(growth(2)).toMatchObject({ stage: 1, name: 'Sprout', toNext: 1, nextName: 'Seedling' });
    expect(growth(7)).toMatchObject({ stage: 3, name: 'Budding' });
    expect(growth(30)).toMatchObject({ stage: 5, name: 'Full bloom', toNext: null });
    expect(growth(500).stage).toBe(5);
    expect(growth(-3).stage).toBe(0);
  });
  it('keeps the same flower for a habit', () => {
    expect(speciesFor('habit-abc')).toBe(speciesFor('habit-abc'));
    expect(SPECIES).toContain(speciesFor('x'));
  });
});
