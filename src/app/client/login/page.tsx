import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `ورود مشتری | ${BRAND.name}` };

export default async function ClientLoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return <main className="login-shell">
    <form className="login-card" method="post" action="/api/client/login">
      <div className="login-brand"><span className="brand-mark"><Logo size={24} /></span><div><strong>{BRAND.name}</strong><span>گزارش ساعت‌ها و کارهای شما</span></div></div>
      {sent ? <div className="notice notice-success">اگر این ایمیل ثبت شده باشد، لینک ورود برایتان ارسال شد. ایمیل خود را (و پوشه‌ی اسپم) بررسی کنید. لینک ۱۵ دقیقه معتبر است.</div> : <>
        <label className="field"><span>ایمیل شما</span><input type="email" name="email" required autoFocus autoComplete="email" dir="ltr" placeholder="name@company.com" /></label>
        {error === "link" && <div className="login-error">این لینک معتبر نیست یا استفاده شده است. دوباره ایمیل خود را وارد کنید.</div>}
        <button type="submit" className="button-primary">ارسال لینک ورود</button>
        <p className="login-hint">رمز عبور لازم نیست؛ یک لینک ورود برای ایمیلتان می‌فرستیم.</p>
      </>}
    </form>
  </main>;
}
