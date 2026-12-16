import { C } from "@/lib/brand";

/** PDF invoice layout colors — spec overrides on brand semantic tokens. */
export const T = {
  primary: "#0B302B",
  accent: "#007866",
  tableHeader: C["brand-soft"],
  border: "#BBCCEC",
  text: "#142F2B",
  textMuted: "#516B65",
  background: "#FFFFFF",
  onPrimary: C["on-brand"],
  surface2: C["surface-2"],
  danger: C.danger,
} as const;