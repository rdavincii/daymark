import {
  Activity, Apple, Bed, Bike, BookOpen, Brain, Coffee, Code, Dumbbell, Droplets, Flame, Flower2, Footprints, Gift, Heart,
  Languages, Leaf, Moon, Music, Palette, PersonStanding, PiggyBank, Pill, Salad, Sparkles, Star, Sun, Sunrise, Target, Timer,
  Users, Wallet, Waves, Zap, Camera, Phone, Mountain, TreePine, Trophy, HeartHandshake, NotebookPen, Check, CheckCheck, Sprout,
  type LucideIcon,
} from 'lucide-react';

/** The icons a habit can use. Keys are what gets stored in the database. */
export const HABIT_ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles, 'book-open': BookOpen, dumbbell: Dumbbell, droplets: Droplets, brain: Brain, heart: Heart, sun: Sun,
  sunrise: Sunrise, moon: Moon, coffee: Coffee, apple: Apple, salad: Salad, bed: Bed, footprints: Footprints, bike: Bike,
  'person-standing': PersonStanding, waves: Waves, leaf: Leaf, flower: Flower2, 'tree-pine': TreePine, mountain: Mountain,
  pill: Pill, activity: Activity, timer: Timer, target: Target, zap: Zap, star: Star, music: Music, palette: Palette,
  code: Code, languages: Languages, camera: Camera, phone: Phone, users: Users, wallet: Wallet, 'piggy-bank': PiggyBank,
  gift: Gift, 'notebook-pen': NotebookPen,
};
export const HABIT_ICON_NAMES = Object.keys(HABIT_ICONS);

/** Icons for achievements (superset). */
const EXTRA: Record<string, LucideIcon> = { flame: Flame, trophy: Trophy, 'heart-handshake': HeartHandshake, check: Check, 'check-check': CheckCheck, sprout: Sprout };

export function Icon({ name, className, size = 20, strokeWidth = 2 }: { name: string; className?: string; size?: number; strokeWidth?: number }) {
  const C = HABIT_ICONS[name] ?? EXTRA[name] ?? Sparkles;
  return <C className={className} size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
