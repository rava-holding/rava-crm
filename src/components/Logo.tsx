// Rava CRM mark from brand/rava (synced, never redrawn). Fills its container; ≤32px uses the compact cut.
export function Logo({ size = 40 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={size <= 32 ? "/brand/mark-compact.svg" : "/brand/mark.svg"} width={size} height={size} alt="Rava CRM" style={{ display: "block", width: "100%", height: "100%" }} />;
}
