import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Building2, LogOut } from "lucide-react";
import { AuthShell } from "@/components/AuthShell";
import { CLIENT_COOKIE, verifyClientSession } from "@/lib/auth";
import { clientCompanies } from "@/lib/portal";

export const dynamic = "force-dynamic";

export default async function ClientHome() {
  const email = await verifyClientSession((await cookies()).get(CLIENT_COOKIE)?.value);
  if (!email) redirect("/client/login");
  const list = await clientCompanies(email);
  if (list.length === 1) redirect(`/client/${list[0].companyId}`);
  return (
    <AuthShell
      subtitle={email}
      footer={
        <form method="post" action="/api/client/logout">
          <button type="submit" className="auth-link auth-link-btn">
            <LogOut size={15} aria-hidden="true" />
            خروج از حساب
          </button>
        </form>
      }
    >
      <div className="auth-form">
        {list.length ? (
          <div className="cp-company-list">
            {list.map(c => (
              <Link key={c.companyId} href={`/client/${c.companyId}`} className="cp-company-link">
                <span className="cp-company-icon" aria-hidden="true"><Building2 size={18} /></span>
                <span>{c.name}</span>
                <ArrowLeft size={16} className="cp-company-arrow" aria-hidden="true" />
              </Link>
            ))}
          </div>
        ) : (
          <p className="login-hint auth-copy">دسترسی‌ای برای این ایمیل ثبت نشده است.</p>
        )}
      </div>
    </AuthShell>
  );
}
