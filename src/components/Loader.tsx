// Brand inline loader (rava-brand motion: carve + pulse). Replaces generic spinners.
export function Loader({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/rava-inline.svg" width={size} height={size} alt="" aria-hidden="true" />;
}
