import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { AuthShell } from "@/components/AuthShell";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `بازیابی رمز عبور | ${BRAND.name}` };

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <AuthShell
      subtitle="بازیابی رمز عبور"
      footer={
        <Link className="auth-link" href="/login">
          <ArrowRight size={15} aria-hidden="true" />
          بازگشت به صفحهٔ ورود
        </Link>
      }
    >
      <form className="auth-form" method="post" action="/api/auth/forgot">
        <label className="field">ایمیل حساب<input name="email" type="email" dir="ltr" autoComplete="username" placeholder="name@example.com" /></label>
        <small>برای بازیابی رمز با حساب مالک می‌توانید ایمیل را خالی بگذارید.</small>
        {sent ? (
          <div className="notice notice-success auth-notice" role="status">
            <CheckCircle2 size={17} aria-hidden="true" />
            <span>اگر ارسال ایمیل تنظیم شده باشد، لینک بازیابی به ایمیل صاحب حساب فرستاده شد. لینک ۳۰ دقیقه معتبر است؛ پوشهٔ هرزنامه را هم بررسی کنید.</span>
          </div>
        ) : (
          <p className="login-hint auth-copy">لینک انتخاب رمز عبور جدید به ایمیل صاحب حساب ارسال می‌شود.</p>
        )}
        <button type="submit" className="button-primary auth-submit">
          {sent ? "ارسال دوبارهٔ لینک" : "ارسال لینک بازیابی"}
        </button>
      </form>
    </AuthShell>
  );
}
