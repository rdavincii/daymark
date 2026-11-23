import type { MuscleId } from '@/lib/workout/catalog';

/**
 * Original muscle outlines, drawn by hand for this app. Only the figure's left half is written (x < 100);
 * the map mirrors it about x = 100. Viewbox is 200 × 410, head at the top.
 */
export interface Shape { id: MuscleId; d: string; /** Thin lines inside the muscle (fibre breaks), drawn but not clickable. */ detail?: string }

export const HEAD = { cx: 100, cy: 24, rx: 14, ry: 18 };

export const BODY = 'M100 41 L93 42 Q92 54 91 60 L70 66 Q56 68 50 82 Q46 100 45 120 L42 146 Q38 170 36 192 Q33 208 38 218 Q46 222 50 212 L54 190 Q58 164 60 146 L64 120 L68 106 Q72 140 76 166 Q80 184 76 204 Q70 230 72 262 Q72 284 76 296 Q74 330 76 360 L79 384 Q76 394 78 400 L97 400 L98 384 Q99 344 98 300 Q100 260 100 214 Z';

export const FRONT: readonly Shape[] = [
  { id: 'traps', d: 'M93 50 L91 62 L66 70 Q76 61 86 55 Z' },
  { id: 'shoulders', d: 'M66 70 Q54 70 50 84 Q49 98 54 108 L64 100 Q66 86 71 75 Z' },
  { id: 'chest', d: 'M100 72 Q82 72 70 82 Q64 96 72 108 Q84 119 100 116 Z', detail: 'M80 112 Q90 106 100 108' },
  { id: 'biceps', d: 'M58 100 Q67 112 64 128 Q62 138 52 144 Q44 132 46 118 Q48 106 58 100 Z', detail: 'M55 110 Q56 124 54 136' },
  { id: 'forearms', d: 'M52 146 Q60 152 58 170 Q56 186 48 198 L41 196 Q39 176 42 160 Q44 150 52 146 Z', detail: 'M50 154 Q50 176 46 192' },
  { id: 'abs', d: 'M100 120 L90 121 Q88 150 90 172 Q92 188 100 196 Z', detail: 'M91 138 L100 138 M90 154 L100 154 M91 170 L100 170' },
  { id: 'obliques', d: 'M88 122 L76 118 Q72 140 76 164 Q80 184 86 194 L90 172 Q88 150 88 122 Z', detail: 'M82 130 Q80 156 84 180' },
  { id: 'quads', d: 'M99 212 Q84 210 77 224 Q73 252 79 280 Q84 292 94 290 Q99 270 99 240 Z', detail: 'M88 226 Q86 258 90 284' },
  { id: 'calves', d: 'M93 304 Q82 306 80 328 Q80 354 86 378 L94 378 Q97 340 93 304 Z', detail: 'M88 312 Q87 340 90 370' },
];

export const BACK: readonly Shape[] = [
  { id: 'traps', d: 'M100 50 L92 56 L70 70 L78 80 L90 92 Q95 100 100 114 Z', detail: 'M92 70 Q96 90 100 104' },
  { id: 'rear_delts', d: 'M66 70 Q54 70 50 84 Q49 98 54 108 L64 100 Q66 86 71 75 Z' },
  { id: 'upper_back', d: 'M90 94 Q80 82 72 84 Q66 98 70 114 Q78 126 91 124 Q94 110 90 94 Z', detail: 'M78 92 Q76 108 82 118' },
  { id: 'lats', d: 'M69 116 Q82 128 92 130 Q94 148 90 168 Q82 164 77 152 Q66 138 69 116 Z' },
  { id: 'lower_back', d: 'M100 166 Q88 168 85 184 Q84 200 92 210 L100 212 Z', detail: 'M94 178 Q93 192 96 204' },
  { id: 'triceps', d: 'M58 100 Q67 112 64 128 Q62 138 52 144 Q44 132 46 118 Q48 106 58 100 Z', detail: 'M55 110 Q56 124 54 136' },
  { id: 'forearms', d: 'M52 146 Q60 152 58 170 Q56 186 48 198 L41 196 Q39 176 42 160 Q44 150 52 146 Z', detail: 'M50 154 Q50 176 46 192' },
  { id: 'glutes', d: 'M100 210 Q84 202 74 216 Q70 234 82 248 Q94 252 100 242 Z' },
  { id: 'hamstrings', d: 'M99 252 Q84 252 78 264 Q74 282 80 298 L92 298 Q99 282 99 252 Z', detail: 'M89 260 Q88 280 90 294' },
  { id: 'calves', d: 'M93 304 Q82 306 80 326 Q80 352 86 376 L94 376 Q97 340 93 304 Z', detail: 'M88 312 Q87 340 90 368' },
];
