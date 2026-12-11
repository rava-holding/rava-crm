import type { Metadata } from "next";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { AuthShell } from "@/components/AuthShell";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `ورود کارفرما | ${BRAND.name}` };

export default async function ClientLoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string; token?: string }> }) {
  const { sent, error, token } = await searchParams;
  return <AuthShell subtitle="گزارش ساعت‌ها و کارهای شما">
    {token ? <form className="auth-form" method="post" action="/api/client/verify">
      <input type="hidden" name="token" value={token} />
      <p className="login-hint auth-copy">برای تکمیل ورود و باز کردن گزارش، دکمهٔ زیر را بزنید. لینک فقط یک بار قابل استفاده است.</p>
      <button type="submit" className="button-primary auth-submit">تأیید و ورود به گزارش</button>
    </form> : sent ? <div className="auth-form"><div className="notice notice-success auth-notice" role="status"><CheckCircle2 size={17} aria-hidden="true" /><span>اگر این ایمیل ثبت شده باشد، لینک ورود برایتان ارسال شد. ایمیل خود (و پوشهٔ هرزنامه) را بررسی کنید. لینک ۱۵ دقیقه معتبر است.</span></div></div> : <form className="auth-form" method="post" action="/api/client/login">
      <label className="field auth-field"><span>ایمیل شما</span><input type="email" name="email" required autoFocus autoComplete="email" dir="ltr" placeholder="name@company.com" className="auth-input" /></label>
      {error === "link" && <div className="login-error" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>این لینک معتبر نیست یا استفاده شده است. دوباره ایمیل خود را وارد کنید.</span></div>}
      <button type="submit" className="button-primary auth-submit">ارسال لینک ورود</button>
      <p className="login-hint auth-copy">رمز عبور لازم نیست؛ یک لینک یک‌بارمصرف به ایمیل شما ارسال می‌شود.</p>
    </form>}
  </AuthShell>;
}
