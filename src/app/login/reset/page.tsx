import { cookies } from "next/headers";
import { FORM_COOKIE, signForm } from "@/lib/auth-form";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { AuthShell } from "@/components/AuthShell";
import { PasswordInput } from "@/components/PasswordInput";
import { BRAND } from "@/lib/brand";
import { staffLinkValid } from "@/lib/team-auth";
import { MIN_PASSWORD, resetTokenValid } from "@/lib/admin-auth";
import { digits } from "@/lib/dates";

export const metadata: Metadata = { title: `انتخاب رمز عبور جدید | ${BRAND.name}` };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  invalid: "رمز باید بین ۱۲ تا ۲۵۶ نویسه باشد و فقط فاصله نباشد.",
  locked: "تلاش‌های زیاد؛ ۱۵ دقیقه دیگر دوباره امتحان کنید.",
  mismatch: "رمز عبور و تکرار آن یکسان نیست.",
  short: `رمز عبور باید حداقل ${digits(MIN_PASSWORD)} نویسه باشد.`,
  link: "لینک نامعتبر، استفاده‌شده یا منقضی است. آخرین ایمیل را باز کنید.",
  server: "ذخیرهٔ رمز عبور ممکن نشد. دوباره امتحان کنید.",
};

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token = "", error } = await searchParams;
  const valid = token.startsWith("staff-") ? await staffLinkValid(token) : await resetTokenValid(token);
  console.info("auth.link.open", { valid });
  const csrf = signForm("reset", (await cookies()).get(FORM_COOKIE)?.value ?? "");
  return (
    <AuthShell
      subtitle="انتخاب رمز عبور جدید"
      footer={
        <Link className="auth-link" href="/login">
          <ArrowRight size={15} aria-hidden="true" />
          بازگشت به صفحهٔ ورود
        </Link>
      }
    >
      {valid ? (
        <form className="auth-form" method="post" action="/api/auth/reset">
        <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="token" value={token} />
          <PasswordInput name="password" label="رمز عبور جدید" minLength={MIN_PASSWORD} autoFocus autoComplete="new-password" />
          <PasswordInput name="confirm" label="تکرار رمز عبور جدید" minLength={MIN_PASSWORD} autoComplete="new-password" />
          <p className="login-hint">حداقل {digits(MIN_PASSWORD)} نویسه وارد کنید.</p>
          {error && errors[error] && (
            <div className="login-error" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>{errors[error]}</span>
            </div>
          )}
          <button type="submit" className="button-primary auth-submit">ذخیرهٔ رمز عبور</button>
        </form>
      ) : (
        <div className="auth-form">
          <div className="login-error" role="alert">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{error === "server" ? errors.server : errors.link}</span>
          </div>
          <Link className="button-primary auth-submit" href="/login/forgot">درخواست لینک جدید</Link>
        </div>
      )}
    </AuthShell>
  );
}
