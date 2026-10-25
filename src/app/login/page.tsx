import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `ورود | ${BRAND.name}` };

const errors: Record<string, string> = {
  wrong: "رمز عبور درست نیست.",
  locked: "تلاش‌های زیادی ناموفق بود. ۱۵ دقیقه دیگر دوباره امتحان کنید.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="login-shell">
    <form className="login-card" method="post" action="/api/auth/login">
      <div className="login-brand"><span className="brand-mark"><Logo size={24} /></span><div><strong>{BRAND.name}</strong><span>{BRAND.tagline}</span></div></div>
      <label className="field"><span>رمز عبور</span><input type="password" name="password" required autoFocus autoComplete="current-password" dir="ltr" /></label>
      {error && errors[error] && <div className="login-error">{errors[error]}</div>}
      <button type="submit" className="button-primary">ورود</button>
    </form>
  </main>;
}
