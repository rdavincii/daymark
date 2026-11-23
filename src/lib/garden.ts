/** Habit garden: each habit is a flower that grows with the days you did it. Pure, so it is easy to test. */
export const STAGES = [
  { min: 0, name: 'Seed' },
  { min: 1, name: 'Sprout' },
  { min: 3, name: 'Seedling' },
  { min: 7, name: 'Budding' },
  { min: 14, name: 'Blooming' },
  { min: 30, name: 'Full bloom' },
] as const;

export interface Growth { stage: number; name: string; days: number; toNext: number | null; nextName: string | null }

/** Growth from the number of days the habit was done. Days never shrink: missing a day does not wilt the flower. */
export function growth(doneDays: number): Growth {
  const days = Math.max(0, Math.floor(doneDays));
  let stage = 0;
  for (let i = 0; i < STAGES.length; i++) if (days >= STAGES[i]!.min) stage = i;
  const next = STAGES[stage + 1];
  return { stage, name: STAGES[stage]!.name, days, toNext: next ? next.min - days : null, nextName: next?.name ?? null };
}

export interface Species { name: string; petal: string; center: string; petals: number }
export const SPECIES: readonly Species[] = [
  { name: 'Tulip', petal: '#f43f5e', center: '#fb7185', petals: 5 },
  { name: 'Daisy', petal: '#f8fafc', center: '#facc15', petals: 10 },
  { name: 'Sunflower', petal: '#fbbf24', center: '#78350f', petals: 12 },
  { name: 'Lavender', petal: '#a78bfa', center: '#7c3aed', petals: 6 },
  { name: 'Poppy', petal: '#f97316', center: '#451a03', petals: 5 },
  { name: 'Cosmos', petal: '#f472b6', center: '#fde047', petals: 8 },
];

/** Each habit keeps the same flower: picked from its id, not from its position in the list. */
export function speciesFor(habitId: string): Species {
  let h = 0;
  for (const c of habitId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SPECIES[h % SPECIES.length]!;
}
