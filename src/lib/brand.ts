export const BRAND = {
  name: "Rava CRM",
  tagline: "مدیریت فروش",
  description: "مشتری‌ها، پروژه‌ها، گفتگوها و پیگیری‌ها در یک فضای ساده.",
};

// Light-theme brand tokens for places CSS variables can't reach (email, PDF, SVG charts). Source: brand/rava (synced).
import tokens from "../../brand/rava/tokens/tokens.json";
export const C = tokens.semantic.light;
