/** Tiny pub-sub so non-React code (actions) can show a toast. */
export type ToastKind = 'info' | 'success' | 'error' | 'reward';
export interface ToastMessage { id: number; kind: ToastKind; text: string; detail?: string; action?: { label: string; run: () => void } }

type Listener = (items: ToastMessage[]) => void;
let items: ToastMessage[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach(l => l(items));

export function toast(text: string, opts: { kind?: ToastKind; detail?: string; action?: ToastMessage['action']; ms?: number } = {}): number {
  const id = nextId++;
  items = [...items.slice(-2), { id, kind: opts.kind ?? 'info', text, detail: opts.detail, action: opts.action }];
  emit();
  const ms = opts.ms ?? (opts.action ? 6000 : opts.kind === 'error' ? 6000 : 3200);
  setTimeout(() => dismissToast(id), ms);
  return id;
}
export function dismissToast(id: number) { items = items.filter(t => t.id !== id); emit(); }
export function subscribeToasts(l: Listener): () => void { listeners.add(l); l(items); return () => { listeners.delete(l); }; }
