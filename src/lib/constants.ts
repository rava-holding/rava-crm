// Shared by client and server; must not import anything server-only.
export const PROJECT_STATUSES = ["در حال انجام", "در انتظار", "تکمیل شده"] as const;
export const ACTIVITY_KINDS = ["یادداشت", "جلسه", "گفتگو"] as const;
export const PRIORITIES = ["فوری", "مهم", "معمولی", "کم"] as const;
export const TASK_STATUSES = ["باز", "در جریان", "معلق", "انجام‌شده", "لغوشده"] as const;
export const TASK_ON_HOLD = "معلق";
export const TASK_CANCELLED = "لغوشده";
// Closed tasks leave the open lists; لغوشده is closed without counting as completed work.
export const isTaskClosed = (status: string) => status === "انجام‌شده" || status === TASK_CANCELLED;
export const FILE_CATEGORIES = ["فایل", "قرارداد", "پیوست جلسه"] as const;
export type FileCategory = (typeof FILE_CATEGORIES)[number];
export const PROJECT_COLORS = ["#0B7A6B", "#F07A5F", "#2B5FC9", "#0A5249", "#74C7B5"] as const;
export const OWNER_SIDES = ["team", "client"] as const;
export const WORKSPACE_TYPES = ["BUSINESS", "PERSONAL"] as const;
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];
export const WORKSPACE_BUSINESS = "BUSINESS" satisfies WorkspaceType;
export const WORKSPACE_PERSONAL = "PERSONAL" satisfies WorkspaceType;
/** UI sidebar filter only; not stored on followups. */
export const WORKSPACE_ALL = "ALL" as const;
export const WORKSPACE_FILTERS = [WORKSPACE_ALL, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL] as const;
export type WorkspaceFilter = (typeof WORKSPACE_FILTERS)[number];
export const PERSONAL_CATEGORIES = ["خانواده", "سلامت", "مالی شخصی", "خانه", "یادگیری", "سفر", "متفرقه"] as const;
/** Preset categories for owner workspace notes (AI should pick or create via create_note_category). */
export const NOTE_CATEGORIES = ["خلاصه جلسات", "تصمیم‌ها", "ایده و طرح", "مرجع و دانش", "پیگیری داخلی", "یادآوری", "متفرقه"] as const;
export const RECURRENCE_FREQS = ["daily", "weekly", "monthly", "yearly"] as const;
export type RecurrenceFreq = (typeof RECURRENCE_FREQS)[number];
export const INVOICE_KINDS = ["پیش‌فاکتور", "فاکتور"] as const;
// پیش‌نویس can still be edited; صادرشده freezes the content (only the status changes after that).
export const INVOICE_STATUSES = ["پیش‌نویس", "صادرشده", "پرداخت‌شده", "باطل"] as const;
export const PAYMENT_METHODS = ["واریز", "چک", "نقد"] as const;
export const RECEIVED_KINDS = ["کالا", "خدمات"] as const; // what we get from a barter partner
export const SELLER_KINDS = ["حقیقی", "حقوقی"] as const;

/** How many Jalali months of time entries the dashboard preloads (current + previous ones). Older months load on demand (`/api/crm?scope=time`). */
export const DASHBOARD_TIME_MONTHS = 6;
