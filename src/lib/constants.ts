// Shared by client and server; must not import anything server-only.
export const PROJECT_STATUSES = ["در حال انجام", "در انتظار", "تکمیل شده"] as const;
export const ACTIVITY_KINDS = ["یادداشت", "جلسه", "گفتگو"] as const;
export const PRIORITIES = ["معمولی", "مهم"] as const;
export const FILE_CATEGORIES = ["فایل", "قرارداد", "پیوست جلسه"] as const;
export const PROJECT_COLORS = ["#0B7A6B", "#F07A5F", "#2B5FC9", "#0A5249", "#74C7B5"] as const;
export const OWNER_SIDES = ["team", "client"] as const;
