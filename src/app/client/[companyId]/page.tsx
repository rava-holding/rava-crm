import type { Metadata } from "next";
import { ClientPortal } from "@/components/ClientPortal";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `گزارش | ${BRAND.name}`, robots: { index: false, follow: false } };

export default async function ClientCompanyPage({ params }: { params: Promise<{ companyId: string }> }) {
  return <ClientPortal companyId={Number((await params).companyId) || 0} />;
}
