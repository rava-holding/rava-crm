// Two interlocking rings: «پیوند» (connection).
export function Logo({ size = 22 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="9" cy="12" r="5.5" stroke="currentColor" strokeWidth="2.4" />
    <circle cx="15" cy="12" r="5.5" stroke="currentColor" strokeWidth="2.4" opacity=".55" />
  </svg>;
}
