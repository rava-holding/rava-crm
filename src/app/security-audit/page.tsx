import Link from "next/link";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { BRAND, C } from "@/lib/brand";

export const metadata: Metadata = {
  title: `گزارش امنیتی | ${BRAND.name}`,
  robots: { index: false, follow: false },
};

type Finding = { id: string; severity: "بالا" | "متوسط" | "پایین"; title: string; fix: string };
type Success = { icon: string; label: string };

const FINDINGS: Finding[] = [
  { id: "S-01", severity: "بالا", title: "تزریق هدر Host و ریدایرکت باز", fix: "اعتبارسنجی Host از APP_URL / ALLOWED_HOSTS و مسیر فقط هم‌سایت" },
  { id: "S-02", severity: "بالا", title: "نبود هدرهای امنیتی (CSP، X-Frame-Options، HSTS)", fix: "هدرهای امنیتی سراسری + CSP sandbox برای دانلودها" },
  { id: "S-03", severity: "بالا", title: "XSS ذخیره‌شده از فایل‌های HTML/SVG آپلودی", fix: "دانلود همیشه attachment/octet-stream + nosniff + no-store + رد آپلود فعال" },
  { id: "S-04", severity: "بالا", title: "قابلیت استفاده مجدد لینک آپلود (replay)", fix: "nonce تصادفی و مصرف اتمیک یک‌باره (بدون migration)" },
  { id: "S-05", severity: "بالا", title: "پذیرش رمز پیش‌فرض change-me و رمز کوتاه", fix: "حداقل ۱۲ نویسه، لیست سیاه رمزهای پیش‌فرض، گارد ADMIN_PASSWORD" },
  { id: "S-06", severity: "متوسط", title: "محدودسازی نرخ ورود قابل دور زدن با XFF جعلی", fix: "لیمیتر کران‌دار + آی‌پی نزدیک‌ترین پروکسی + سقف جهانی" },
  { id: "S-07", severity: "متوسط", title: "نبود سقف حجم بدنه (مصرف حافظه)", fix: "استریم با سقف واقعی: آپلود ۵MB، JSON ادمین ۱۰MB، اکشن مشتری ۶۴KB" },
  { id: "S-08", severity: "متوسط", title: "نبود بررسی Origin/Content-Type در APIهای تغییردهنده", fix: "isCrossOrigin + requireJson روی /api/crm و /api/client/action" },
  { id: "S-09", severity: "متوسط", title: "پرچم Secure کوکی و پاک‌سازی ناقص خروج", fix: "کوکی مبتنی بر HTTPS واقعی + خروج با همان پرچم‌ها و عمومی" },
  { id: "S-10", severity: "متوسط", title: "نبود throttle روی reset و هزینه scrypt", fix: "لیمیتر + سقف طول توکن/رمز + اعتبارسنجی هش ذخیره‌شده" },
  { id: "S-11", severity: "پایین", title: "بدون سقف طول/نرخ در verify لینک جادویی", fix: "سقف توکن ۲۵۶ و ۳۰ تلاش در ۱۵ دقیقه برای هر آی‌پی" },
  { id: "S-12", severity: "پایین", title: "نشت توکن لینک جادویی/MCP از طریق Referer", fix: "Referrer-Policy: no-referrer + no-store در مسیرهای توکن‌دار" },
];

const EVIDENCE: Success[] = [
  { icon: "✅", label: "۹۱ تست خودکار پاس شد (۶۶ تست قبلی + ۲۵ تست امنیتی جدید)" },
  { icon: "✅", label: "بدون احراز هویت → 401 و کوکی جعلی → 401" },
  { icon: "✅", label: "درخواست از Origin مهاجم → 403 و Content-Type غیر JSON → 415" },
  { icon: "✅", label: "آپلود HTML → 415 · آپلود ۶ مگابایتی → 413 · لینک آپلود بار دوم → رد" },
  { icon: "✅", label: "دانلود فایل: attachment + nosniff + no-store + CSP؛ HTML/SVG هرگز اجرا نمی‌شود" },
  { icon: "✅", label: "X-Forwarded-Host مهاجم در Location بازتاب نمی‌شود" },
  { icon: "✅", label: "۸ تلاش ناموفق → قفل با Retry-After؛ رمز ضعیف در reset رد و توکن مصرف نشد" },
  { icon: "✅", label: "Reset با رمز قوی ذخیره شد، ورود موفق و استفاده مجدد از لینک رد شد" },
  { icon: "✅", label: "next build، next typegen و tsc بدون خطا" },
];

const RESIDUAL = [
  "نشست‌های امنیتی stateless پس از تغییر رمز تا ۳۰ روز معتبر می‌مانند؛ پیشنهاد: جدول session-version و بررسی در proxy.",
  "توکن MCP برای کانکتورهای بدون هدر در مسیر URL است (با Referrer-Policy کاهش یافته)؛ در آینده فقط Bearer.",
  "CSP به دلیل اسکریپت inline مربوط به Next/تم، unsafe-inline دارد؛ مهاجرت به nonce در گام بعد.",
  "رندر PDF با Chromium نیازمند --no-sandbox در کانتینر است؛ ایزوله‌سازی و کاربر غیر root توصیه می‌شود.",
  "لیمیت نرخ درون‌پروسه‌ای است؛ برای چند نمونه، Redis/DB لازم است.",
];

const severityStyle: Record<Finding["severity"], { bg: string; fg: string }> = {
  "بالا": { bg: C["danger-bg"], fg: C.danger },
  "متوسط": { bg: C["warning-bg"], fg: C.warning },
  "پایین": { bg: C["info-bg"], fg: C.info },
};

const card: CSSProperties = {
  background: C.surface,
  border: `1px solid ${C.border}`,
  borderRadius: 14,
  padding: "18px 20px",
};

const button = (variant: "primary" | "ghost"): CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  padding: "10px 18px",
  borderRadius: 10,
  textDecoration: "none",
  fontWeight: 700,
  fontSize: 14,
  background: variant === "primary" ? C["brand-primary"] : C.surface,
  color: variant === "primary" ? C["on-brand"] : C["brand-text"],
  border: variant === "primary" ? `1px solid ${C["brand-primary"]}` : `1px solid ${C["border-strong"]}`,
});

export default function SecurityAuditPage() {
  const fixes = FINDINGS.length;
  return (
    <main dir="rtl" lang="fa" style={{ background: C.bg, color: C.text, minHeight: "100vh", padding: "32px 16px 64px" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <section style={{ ...card, background: `linear-gradient(135deg, ${C["brand-soft"]}, ${C.surface})`, borderColor: C["brand-soft"] }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <p style={{ margin: 0, fontSize: 12, letterSpacing: 1, color: C["brand-primary"], fontWeight: 700 }}>
                {BRAND.name} · گزارش محرمانه (فقط مالک)
              </p>
              <h1 style={{ margin: "6px 0 6px", fontSize: 26, color: C["brand-ink"] }}>ممیزی و رفع مشکلات امنیتی</h1>
              <p style={{ margin: 0, color: C["text-muted"], fontSize: 14, lineHeight: 1.9 }}>
                شاخه پیشنهادی <code style={{ direction: "ltr", display: "inline-block" }}>security/hardening-audit</code> · تمام موارد
                با تست خودکار و تست HTTP واقعی تأیید شده‌اند.
              </p>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <a style={button("primary")} href="/security/rava-crm-security-fixes.patch" download>
                ⬇️ دریافت پچ (git apply)
              </a>
              <a style={button("ghost")} href="/security/SECURITY_PR.md" target="_blank" rel="noreferrer">
                📄 متن PR
              </a>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 18 }}>
            {[
              { label: "مورد رفع‌شده", value: String(fixes) },
              { label: "تست موفق", value: "۹۱" },
              { label: "تست امنیتی جدید", value: "۲۵" },
              { label: "Migration لازم", value: "۰" },
            ].map(stat => (
              <div key={stat.label} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px" }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: C["brand-ink"] }}>{stat.value}</div>
                <div style={{ fontSize: 12, color: C["text-muted"] }}>{stat.label}</div>
              </div>
            ))}
          </div>
        </section>

        <section style={card}>
          <h2 style={{ margin: "0 0 12px", fontSize: 18, color: C["brand-ink"] }}>یافته‌ها و اصلاحات</h2>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
              <thead>
                <tr style={{ textAlign: "right", color: C["text-muted"], fontSize: 12 }}>
                  <th style={{ padding: "8px 6px" }}>کد</th>
                  <th style={{ padding: "8px 6px" }}>شدت</th>
                  <th style={{ padding: "8px 6px" }}>مشکل</th>
                  <th style={{ padding: "8px 6px" }}>اصلاح</th>
                  <th style={{ padding: "8px 6px" }}>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {FINDINGS.map(f => (
                  <tr key={f.id} style={{ borderTop: `1px solid ${C.border}` }}>
                    <td style={{ padding: "9px 6px", direction: "ltr", fontWeight: 700, color: C["brand-primary"] }}>{f.id}</td>
                    <td style={{ padding: "9px 6px" }}>
                      <span style={{ ...severityStyle[f.severity], padding: "2px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 700 }}>
                        {f.severity}
                      </span>
                    </td>
                    <td style={{ padding: "9px 6px", lineHeight: 1.8 }}>{f.title}</td>
                    <td style={{ padding: "9px 6px", color: C["text-muted"], lineHeight: 1.8 }}>{f.fix}</td>
                    <td style={{ padding: "9px 6px", color: C.success, fontWeight: 700, whiteSpace: "nowrap" }}>رفع شد</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 12.5, color: C["text-muted"] }}>
            جزئیات کامل، سناریوی بهره‌برداری و شواهد در{" "}
            <a href="/security/SECURITY_AUDIT.md" target="_blank" rel="noreferrer" style={{ color: C["brand-primary"] }}>
              SECURITY_AUDIT.md
            </a>{" "}
            و{" "}
            <a href="/security/SECURITY_PR.md" target="_blank" rel="noreferrer" style={{ color: C["brand-primary"] }}>
              SECURITY_PR.md
            </a>
            .
          </p>
        </section>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
          <section style={card}>
            <h2 style={{ margin: "0 0 12px", fontSize: 18, color: C["brand-ink"] }}>شواهد تست</h2>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 9 }}>
              {EVIDENCE.map(item => (
                <li key={item.label} style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.9 }}>
                  <span aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </section>

          <section style={card}>
            <h2 style={{ margin: "0 0 12px", fontSize: 18, color: C["brand-ink"] }}>ریسک‌های باقی‌مانده</h2>
            <ul style={{ margin: 0, paddingInlineStart: 18, display: "flex", flexDirection: "column", gap: 8, fontSize: 13.5, lineHeight: 1.9, color: C.text }}>
              {RESIDUAL.map(item => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        </div>

        <section style={card}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18, color: C["brand-ink"] }}>استقرار و بازگشت</h2>
          <ol style={{ margin: 0, paddingInlineStart: 20, fontSize: 13.5, lineHeight: 2 }}>
            <li>
              مقادیر محیطی: <code style={{ direction: "ltr" }}>ADMIN_PASSWORD</code> قوی (۱۲+ نویسه)،{" "}
              <code style={{ direction: "ltr" }}>SESSION_SECRET</code> تصادفی (۳۲+ نویسه) و در صورت نیاز{" "}
              <code style={{ direction: "ltr" }}>ALLOWED_HOSTS</code>.
            </li>
            <li>
              اجرای <code style={{ direction: "ltr" }}>npm ci && npm test && npm run build</code> و ری‌استارت سرویس.
            </li>
            <li>هیچ migration دیتابیسی لازم نیست؛ بازگشت با <code style={{ direction: "ltr" }}>git revert</code> انجام می‌شود.</li>
            <li>در صورت قفل‌شدن ورود با رمز قدیمی: مقدار env را عوض کنید یا از «فراموشی رمز عبور» استفاده کنید.</li>
          </ol>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 }}>
            <a style={button("primary")} href="/security/rava-crm-security-fixes.patch" download>
              ⬇️ rava-crm-security-fixes.patch
            </a>
            <Link style={button("ghost")} href="/">
              بازگشت به CRM
            </Link>
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 12, color: C["text-muted"], lineHeight: 1.9 }}>
            پچ با <code style={{ direction: "ltr" }}>git am</code> یا{" "}
            <code style={{ direction: "ltr" }}>git apply --index</code> روی مخزن اصلی قابل اعمال است. این صفحه و فایل‌های
            گزارش، بخشی از خروجی ممیزی هستند و در صورت تمایل می‌توانید حذفشان کنید.
          </p>
        </section>
      </div>
    </main>
  );
}
