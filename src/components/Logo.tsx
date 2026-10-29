// Rava CRM: an open loop (follow-up that keeps going) closing on a check mark.
export function Logo({ size = 22 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M20 9.2A8.5 8.5 0 1 1 15.6 4.3" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    <path d="M8.2 12.2l2.7 2.7 8.6-8.6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
