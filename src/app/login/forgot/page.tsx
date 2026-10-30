import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `بازیابی رمز عبور | ${BRAND.name}` };

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return <main className="login-shell">
    <form className="login-card" method="post" action="/api/auth/forgot">
      <div className="login-brand"><span className="brand-mark"><Logo /></span><div><strong>{BRAND.name}</strong><span>بازیابی رمز عبور</span></div></div>
      {sent ? <p className="login-hint">اگر ارسال ایمیل تنظیم شده باشد، لینک بازیابی به ایمیل صاحب حساب فرستاده شد. لینک ۳۰ دقیقه معتبر است. (پوشه‌ی هرزنامه را هم ببینید.)</p>
        : <p className="login-hint">لینک انتخاب رمز جدید به ایمیل صاحب حساب فرستاده می‌شود.</p>}
      <button type="submit" className="button-primary">{sent ? "ارسال دوباره‌ی لینک" : "ارسال لینک به ایمیل"}</button>
      <Link className="login-hint" href="/login">بازگشت به صفحه‌ی ورود</Link>
    </form>
  </main>;
}
