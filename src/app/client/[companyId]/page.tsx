import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ClientPortal } from "@/components/ClientPortal";
import { BRAND } from "@/lib/brand";
import { CLIENT_COOKIE, verifyClientSession } from "@/lib/auth";
import { clientCompanies } from "@/lib/portal";

export const metadata: Metadata = { title: `گزارش | ${BRAND.name}`, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ClientCompanyPage({ params }: { params: Promise<{ companyId: string }> }) {
  const email = await verifyClientSession((await cookies()).get(CLIENT_COOKIE)?.value);
  if (!email) redirect("/client/login");
  const companyId = Number((await params).companyId);
  if (!Number.isSafeInteger(companyId) || companyId <= 0 || !(await clientCompanies(email)).some(c => c.companyId === companyId)) redirect("/client");
  return <ClientPortal companyId={companyId} />;
}
