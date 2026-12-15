import { cookies } from "next/headers";
import { FORM_COOKIE, signForm } from "@/lib/auth-form";
import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { AuthShell } from "@/components/AuthShell";
import { PasswordInput } from "@/components/PasswordInput";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `ورود به سامانه | ${BRAND.name}` };

const errors: Record<string, string> = {
  form: "اعتبار فرم تمام شده است. دوباره تلاش کنید.",
  server: "ورود ممکن نشد. دوباره تلاش کنید.",
  wrong: "ایمیل یا رمز عبور درست نیست.",
  locked: "تلاش‌های زیادی ناموفق بود. ۱۵ دقیقه دیگر دوباره امتحان کنید.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; reset?: string }> }) {
  const { error, reset } = await searchParams;
  const csrf = signForm("login", (await cookies()).get(FORM_COOKIE)?.value ?? "");
  return (
    <AuthShell
      subtitle={BRAND.tagline}
      footer={<Link className="auth-link" href="/login/forgot">فراموشی رمز عبور</Link>}
    >
      <form className="auth-form" method="post" action="/api/auth/login">
        <input type="hidden" name="csrf" value={csrf} />
        <label className="field">ایمیل حساب<input name="email" type="email" dir="ltr" autoComplete="username" placeholder="name@example.com" /></label>
        <small>برای ورود با حساب مالک می‌توانید ایمیل را خالی بگذارید.</small>
        <PasswordInput name="password" label="رمز عبور" autoComplete="current-password" />
        {reset === "ok" && (
          <div className="notice notice-success auth-notice" role="status">
            <CheckCircle2 size={17} aria-hidden="true" />
            <span>رمز عبور جدید ذخیره شد؛ اکنون می‌توانید وارد شوید.</span>
          </div>
        )}
        {error && errors[error] && (
          <div className="login-error" role="alert">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{errors[error]}</span>
          </div>
        )}
        <button type="submit" className="button-primary auth-submit">ورود به سامانه</button>
      </form>
    </AuthShell>
  );
}
