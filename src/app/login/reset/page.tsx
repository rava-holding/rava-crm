import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";
import { MIN_PASSWORD, resetTokenValid } from "@/lib/admin-auth";

export const metadata: Metadata = { title: `رمز جدید | ${BRAND.name}` };
export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  mismatch: "رمز و تکرار آن یکسان نیست.",
  short: `رمز عبور حداقل ${MIN_PASSWORD} نویسه باشد.`,
  link: "لینک نامعتبر است یا منقضی شده.",
  server: "ذخیره‌ی رمز ممکن نشد. دوباره امتحان کنید.",
};

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token = "", error } = await searchParams;
  const valid = await resetTokenValid(token);
  return <main className="login-shell">
    <form className="login-card" method="post" action="/api/auth/reset">
      <div className="login-brand"><span className="brand-mark"><Logo /></span><div><strong>{BRAND.name}</strong><span>انتخاب رمز جدید</span></div></div>
      {valid ? <>
        <input type="hidden" name="token" value={token} />
        <label className="field"><span>رمز جدید</span><input type="password" name="password" required minLength={MIN_PASSWORD} autoFocus autoComplete="new-password" dir="ltr" /></label>
        <label className="field"><span>تکرار رمز جدید</span><input type="password" name="confirm" required minLength={MIN_PASSWORD} autoComplete="new-password" dir="ltr" /></label>
        {error && errors[error] && <div className="login-error">{errors[error]}</div>}
        <button type="submit" className="button-primary">ذخیره‌ی رمز</button>
      </> : <>
        <div className="login-error">{errors.link}</div>
        <Link className="button-primary" href="/login/forgot" style={{ textAlign: "center", lineHeight: "44px" }}>درخواست لینک جدید</Link>
      </>}
    </form>
  </main>;
}
