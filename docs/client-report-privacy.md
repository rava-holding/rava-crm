# محرمانگی هویت اعضای تیم اجرایی در گزارش‌های مشتری (P0)

## قانون قطعی کسب‌وکار
هویت اعضای تیم اجرایی راوا (نام، شناسه، سهم ساعت نفر و مسئول داخلی تسک‌ها) جزء اطلاعات داخلی شرکت است و **تحت هیچ شرایطی** نباید در خروجی‌ها و مسیرهای قابل دسترس مشتری نمایش داده شود.

## مرزهای پیاده‌سازی سمت سرور (Server-Side Enforcement)

| مسیر / خروجی | وضعیت مجاز | سازوکار سمت سرور |
| --- | --- | --- |
| گزارش PDF مشتری (`src/lib/pdf.ts`) | بدون ستون «نفر»، بدون نمودار «سهم هر نفر»، بدون مسئول داخلی تسک | `reportPdfHtml()` ورودی را از `toClientReport()` عبور می‌دهد؛ جدول جزئیات ۴ ستونه (`تاریخ`، `پروژه`، `ساعت`، `شرح کار` با عرض ۶۲٪ برای شرح کار) است |
| ایمیل و خلاصه متنی (`src/lib/weekly.ts`) | بدون `سهم هر نفر` و بدون نام اعضای تیم | `sendReport()` از `buildClientReport()` استفاده می‌کند؛ `reportHtml()` از `toClientReport()` عبور می‌دهد |
| پیش‌نمایش گزارش مشتری (`GET /api/report` بدون `internal=1`، `ReportModal.tsx`) | بدون `byPerson`، بدون `charts.people` و بدون `entries[].person` | `GET /api/report` به‌طور پیش‌فرض `buildClientReport()` برمی‌گرداند |
| پورتال مشتری (`GET /api/client/report`، `ClientPortal.tsx`) | بدون کارت «به تفکیک نفر»، بدون ستون «نفر»، بدون مسئول `team` | `getClientReport()` با allowlist صریح فیلدها ساخته می‌شود و کامنت‌های `owner` به `OWNER_NAME` نرمال می‌شوند |
| کارهای اشتراک‌گذاری‌شده (`sharedTasks` در `src/lib/portal.ts`) | `assignee` فقط برای `ownerSide === "client"` | برای تسک‌های `team` مقدار `assignee` روی سرور به `""` پاک می‌شود |
| ابزارهای MCP پیش‌نمایش (`preview_report`, `preview_weekly_report`) | بدون `byPerson` و بدون `person` | از `buildClientReport()` استفاده می‌کنند |
| گزارش‌های مدیریتی داخلی (`HoursSection`, `CompanyPortalPanel`, `CompanyReportsPage` با `internal=1`, MCP `get_time_summary` و `list_time_entries`) | دست‌نخورده و کامل | همچنان از `buildReport()`, `getTimeSummary()` و `listTimeEntries()` استفاده می‌کنند و دیتابیس تغییر نمی‌کند |
| خروجی‌های جدید (Excel / CSV / API / Webhook) | ممنوعیت مطلق افشای هویت تیم اجرایی | هر خروجی جدید باید از `buildClientReport()` / `toClientReport()` تغذیه شود و تست رگرسیون در `client-report-privacy.test.ts` داشته باشد |

## چک‌لیست توسعه‌دهندگان و عامل‌های هوش مصنوعی
1. پیش از هر تغییر در گزارش‌ها، پورتال، ایمیل، PDF یا خروجی‌های فایل، `AGENTS.md` و `CLAUDE.md` را مطالعه کنید.
2. هرگز داده‌های هویتی تیم را صرفاً در UI پنهان نکنید؛ حذف باید در لایه سرور انجام شود.
3. در ثبت ساعت (`log_time`)، نام اعضای تیم اجرایی را داخل `description` قابل مشاهده برای مشتری ننویسید.
4. پس از تغییر، `npm test` (به‌ویژه `src/lib/__tests__/client-report-privacy.test.ts`) را اجرا کنید.
