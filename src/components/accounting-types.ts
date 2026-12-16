// Shapes of the accounting data the web app gets from GET /api/crm (see src/lib/accounting.ts). Amounts are rials.
import type { InvoiceTotals } from "@/lib/money";

export type Seller = {
  name: string; personKind: string; nationalId: string; economicCode: string; registrationNo: string; address: string; postalCode: string;
  phone: string; email: string; bankName: string; accountNo: string; iban: string; vatRegistered: boolean; footerNote: string;
};
export type Milestone = { id: number; projectId: number; title: string; percent: number; amount: number; servicePercent: number; dueNote: string; dueDate: string; sort: number };
export type InvoiceLine = { id?: number; description: string; quantity: number; unitPrice: number; discount: number; vat: number };
export type InvoiceDeduction = { id?: number; title: string; amount: number; refundable: boolean };
export type Invoice = {
  id: number; number: string; kind: string; status: string; companyId: number; projectId: number | null; milestoneId: number | null;
  issueDate: string; validDays: number; title: string; notes: string; companyName: string; projectName: string;
  lines: InvoiceLine[]; deductions: InvoiceDeduction[]; totals: InvoiceTotals;
};
export type Payment = { id: number; companyId: number; projectId: number | null; invoiceId: number | null; paidOn: string; amount: number; method: string; reference: string; note: string; companyName: string; invoiceNumber: string };
export const receiptLabels = { received: "دریافت‌شده", returned: "مرجوع‌شده", void: "باطل‌شده" };
type ReceiptStatus = keyof typeof receiptLabels;
export type ReceivedItem = {
  status: ReceiptStatus;
  originalTotal: number;
  statusHistory: { status: ReceiptStatus; changedOn: string; reason: string; originalTotal: number }[];
  id: number; companyId: number; projectId: number | null; projectName: string; receivedOn: string; kind: string; title: string; quantity: number; unitPrice: number; total: number; url: string; note: string; companyName: string };
type BalanceRow = { projectId: number | null; contractAmount: number | null; invoiced: number; payable: number; held: number; received: number; dueNow: number; leftOnContract: number | null };
export type Balance = BalanceRow & { companyId: number; companyName: string; receivedInKind: number; drafts: number; projects: (BalanceRow & { name: string })[] };
export type AccountingData = { seller: Seller; milestones: Milestone[]; invoices: Invoice[]; payments: Payment[]; receivedItems: ReceivedItem[]; balances: Balance[] };
export type Ref = { id: number; name: string; companyId?: number | null; contractAmount?: number | null; contractTitle?: string };

/** POSTs an action to /api/crm; throws with the server's Persian message on failure. */
export async function crmAction<T = { success: boolean }>(action: string, payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, payload }) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "خطا در ذخیره‌سازی");
  return json;
}

export const STATUS_CHIP: Record<string, string> = { "پیش‌نویس": "", "صادرشده": "warn", "پرداخت‌شده": "ok", "باطل": "void" };
