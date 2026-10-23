export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--c-accent)" />
      <path d="M18 36a14 14 0 0 1 28 0z" fill="var(--c-accent-ink)" />
      <rect x="14" y="39" width="36" height="3.6" rx="1.8" fill="var(--c-accent-ink)" />
      <rect x="22" y="45.5" width="20" height="3.6" rx="1.8" fill="var(--c-accent-ink)" opacity=".7" />
    </svg>
  );
}
