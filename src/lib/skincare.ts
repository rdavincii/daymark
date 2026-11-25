/**
 * Skincare routine: a day and a night routine, with the three actives rotated.
 *  - Day: vitamin C under sunscreen (antioxidant protection).
 *  - Night: retinol on some nights, niacinamide + moisturiser on "recovery" nights in between.
 * General guidance only (not medical advice). Pure functions.
 */
import { diffDays, weekdayOf, type LocalDate } from './dates';

export type Skin = 'normal' | 'oily' | 'dry' | 'combination' | 'sensitive';
export type Experience = 'new' | 'some' | 'regular';
export type Active = 'retinol' | 'niacinamide' | 'vitamin_c';
export interface SkincareConfig { skin: Skin; experience: Experience; /** When the retinol frequency was last set; steps up are judged from here. */ since: LocalDate | null }

export const DEFAULT_SKINCARE: SkincareConfig = { skin: 'normal', experience: 'new', since: null };
export const SKINS: { value: Skin; label: string }[] = [
  { value: 'normal', label: 'Normal' }, { value: 'oily', label: 'Oily' }, { value: 'dry', label: 'Dry' }, { value: 'combination', label: 'Combination' }, { value: 'sensitive', label: 'Sensitive' },
];
export const EXPERIENCES: { value: Experience; label: string; hint: string }[] = [
  { value: 'new', label: 'New to retinol', hint: 'Never used it, or not for a long time.' },
  { value: 'some', label: 'Used it before', hint: 'Skin has handled it a few weeks without trouble.' },
  { value: 'regular', label: 'Regular user', hint: 'Use it comfortably every week.' },
];
export const ACTIVE_NAME: Record<Active, string> = { retinol: 'Retinol', niacinamide: 'Niacinamide', vitamin_c: 'Vitamin C' };

/** Marker written to a routine's note when the person says their skin was irritated. */
export const IRRITATED_NOTE = 'Skin irritated';

export const parseSkincare = (raw: unknown): SkincareConfig & { configured: boolean } => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const skin = SKINS.find(s => s.value === r.skin)?.value;
  const experience = EXPERIENCES.find(e => e.value === r.experience)?.value;
  const since = typeof r.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.since) ? r.since : null;
  return { skin: skin ?? 'normal', experience: experience ?? 'new', since, configured: !!(skin && experience) };
};

/** Retinol nights a week. Sensitive skin stays at 2 however experienced. */
export function retinolNights(c: SkincareConfig): number {
  const n = { new: 2, some: 3, regular: 4 }[c.experience];
  return c.skin === 'sensitive' ? Math.min(n, 2) : n;
}
const RETINOL_DAYS: Record<number, number[]> = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 3, 5, 0] };   // spread out; four nights can't avoid one back-to-back pair
export const retinolWeekdays = (n: number) => RETINOL_DAYS[n] ?? RETINOL_DAYS[2]!;
/** Vitamin C every morning, or every other morning on sensitive skin. */
export const vitaminCWeekdays = (c: SkincareConfig) => (c.skin === 'sensitive' ? [1, 3, 5] : [0, 1, 2, 3, 4, 5, 6]);

/** Which active goes on at night. When `paused` (skin recently irritated) retinol is skipped. */
export const nightActive = (weekday: number, c: SkincareConfig, paused = false): 'retinol' | 'niacinamide' =>
  !paused && retinolWeekdays(retinolNights(c)).includes(weekday) ? 'retinol' : 'niacinamide';

export interface Step { key: string; title: string; detail: string; active?: Active }

const CLEANSER: Record<Skin, string> = {
  normal: 'Gentle gel or cream cleanser.', oily: 'Gel or foaming cleanser, no harsh scrubs.', dry: 'Cream or milk cleanser. Skip foaming ones.',
  combination: 'Gentle gel cleanser.', sensitive: 'Fragrance-free, soap-free cleanser. Lukewarm water.',
};
const MOISTURISER: Record<Skin, string> = {
  normal: 'Light cream.', oily: 'Light gel or lotion.', dry: 'Richer cream with ceramides.', combination: 'Light lotion, a little more on dry areas.', sensitive: 'Fragrance-free barrier cream with ceramides.',
};

export function routine(period: 'am' | 'pm', weekday: number, c: SkincareConfig, paused = false): Step[] {
  if (period === 'am') {
    const vitC = vitaminCWeekdays(c).includes(weekday);
    return [
      { key: 'cleanse', title: 'Cleanse', detail: `${CLEANSER[c.skin]} Dry skin can just rinse with water.` },
      vitC
        ? { key: 'vitamin_c', title: 'Vitamin C serum', detail: 'A few drops on dry skin, then wait a minute.', active: 'vitamin_c' }
        : { key: 'niacinamide', title: 'Niacinamide serum', detail: 'Rest day for vitamin C. Niacinamide calms and keeps oil in check.', active: 'niacinamide' },
      { key: 'moisturise', title: 'Moisturise', detail: MOISTURISER[c.skin] },
      { key: 'spf', title: 'Sunscreen SPF 30+', detail: 'Every morning, even indoors. Two finger-lengths for face and neck.' },
    ];
  }
  const a = nightActive(weekday, c, paused);
  return [
    { key: 'cleanse', title: 'Cleanse', detail: `${CLEANSER[c.skin]} Use an oil or balm first if you wore sunscreen over makeup.` },
    a === 'retinol'
      ? { key: 'retinol', title: 'Retinol', detail: 'Pea-sized amount on fully dry skin. Avoid eyes and corners of the nose and mouth.', active: 'retinol' }
      : { key: 'niacinamide', title: 'Niacinamide serum', detail: paused ? 'Recovery while skin settles. No retinol for now.' : 'Recovery night. Retinol rests so skin can rebuild.', active: 'niacinamide' },
    { key: 'moisturise', title: 'Moisturise', detail: a === 'retinol' && c.skin === 'sensitive' ? `${MOISTURISER[c.skin]} Put some on before the retinol too (the “sandwich”).` : MOISTURISER[c.skin] },
  ];
}

export interface Suggestion { id: string; level: 'warn' | 'good' | 'info'; text: string; /** Set when the suggestion can be applied with one tap. */ action?: 'step_up' }

export interface SuggestInput { today: LocalDate; /** Dates the person marked irritated. */ irritated: readonly LocalDate[]; /** Night routines done in the last 28 days. */ pmDone28: number }

/** Days since the latest irritation, or null when there is none. */
export const daysSinceIrritated = (irritated: readonly LocalDate[], today: LocalDate): number | null =>
  irritated.length ? Math.min(...irritated.filter(d => d <= today).map(d => diffDays(today, d))) : null;

export const pausedNow = (irritated: readonly LocalDate[], today: LocalDate) => { const d = daysSinceIrritated(irritated, today); return d !== null && d <= 2; };

const NEXT: Record<Experience, Experience | null> = { new: 'some', some: 'regular', regular: null };
export const nextExperience = (c: SkincareConfig): Experience | null => (c.skin === 'sensitive' ? null : NEXT[c.experience]);

export function suggestions(c: SkincareConfig, i: SuggestInput): Suggestion[] {
  const out: Suggestion[] = [];
  const since = daysSinceIrritated(i.irritated, i.today);
  if (since !== null && since <= 2) out.push({ id: 'paused', level: 'warn', text: 'Your skin felt irritated recently, so retinol is paused. Use recovery nights (niacinamide and a plain moisturiser) for 3 days, skip vitamin C if it stings, and keep the sunscreen on.' });
  else if (since !== null && since <= 14) out.push({ id: 'hold', level: 'info', text: 'Irritation in the last two weeks. Stay at your current retinol nights and do not add anything new yet.' });

  const next = nextExperience(c);
  const days = c.since ? diffDays(i.today, c.since) : null;
  if (next && days !== null && days >= 28 && (since === null || since > 28) && i.pmDone28 >= 8) {
    out.push({ id: 'step_up', level: 'good', text: `Four weeks at ${retinolNights(c)} retinol nights a week with no irritation. You could go up to ${retinolNights({ ...c, experience: next })}.`, action: 'step_up' });
  } else if (next && days !== null && days < 28) {
    out.push({ id: 'wait', level: 'info', text: `Give ${retinolNights(c)} retinol nights a full 4 weeks (${28 - days} days to go) before increasing. Skin takes weeks to adapt.` });
  }

  out.push(
    { id: 'spf', level: 'info', text: 'Sunscreen every morning matters most, especially with retinol and vitamin C. Reapply every 2 hours outdoors.' },
    { id: 'one_at_a_time', level: 'info', text: 'Add one new active at a time and wait about a week before the next. Patch test on your jaw first.' },
    { id: 'no_stack', level: 'info', text: 'Do not use retinol on the same night as exfoliating acids (AHA/BHA) or benzoyl peroxide.' },
    { id: 'conc', level: 'info', text: 'Start low: retinol 0.1–0.3%, vitamin C 10–15%, niacinamide 4–5%. Stronger is not faster.' },
  );
  if (c.skin === 'sensitive') out.push({ id: 'sensitive', level: 'info', text: 'Sensitive skin: retinol stays at 2 nights, vitamin C every other morning. Consider a gentler vitamin C derivative.' });
  if (c.skin === 'oily') out.push({ id: 'oily', level: 'info', text: 'Oily skin tolerates retinol well and benefits from niacinamide. Do not skip moisturiser.' });
  if (c.skin === 'dry') out.push({ id: 'dry', level: 'info', text: 'Dry skin: moisturise right after serums while skin is slightly damp, and use a richer cream on retinol nights.' });
  out.push({ id: 'safety', level: 'warn', text: 'Avoid retinol if you are pregnant or breastfeeding, and ask a doctor if unsure. See a dermatologist for acne, rashes or anything that hurts. This is general guidance, not medical advice.' });
  return out;
}

/** Week laid out Monday to Sunday: which active goes on each morning and night. */
export function weekRotation(c: SkincareConfig, paused = false) {
  return [1, 2, 3, 4, 5, 6, 0].map(weekday => ({
    weekday,
    am: vitaminCWeekdays(c).includes(weekday) ? 'vitamin_c' as const : 'niacinamide' as const,
    pm: nightActive(weekday, c, paused),
  }));
}
export const todayWeekday = (d: LocalDate) => weekdayOf(d);
