import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";
import { CLIENT_COOKIE, verifyClientSession } from "@/lib/auth";
import { clientCompanies } from "@/lib/portal";

export const dynamic = "force-dynamic";

export default async function ClientHome() {
  const email = await verifyClientSession((await cookies()).get(CLIENT_COOKIE)?.value);
  if (!email) redirect("/client/login");
  const list = await clientCompanies(email);
  if (list.length === 1) redirect(`/client/${list[0].companyId}`);
  return <main className="login-shell">
    <div className="login-card">
      <div className="login-brand"><span className="brand-mark"><Logo size={24} /></span><div><strong>{BRAND.name}</strong><span>{email}</span></div></div>
      {list.length ? <div className="cp-company-list">{list.map(c => <Link key={c.companyId} href={`/client/${c.companyId}`} className="cp-company-link"><Building2 size={18} />{c.name}</Link>)}</div> : <p className="login-hint">دسترسی‌ای برای این ایمیل ثبت نشده است.</p>}
      <form method="post" action="/api/client/logout"><button type="submit" className="button-secondary">خروج</button></form>
    </div>
  </main>;
}
