/**
 * Renders synthetic invoice PDF samples (no real client data).
 * Usage: npx tsx scripts/invoice/render-samples.mts
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

process.env.DATABASE_URL ??= "postgresql://sample:sample@127.0.0.1:5432/sample";

const { invoicePdfHtml } = await import("../../src/lib/invoice/document.ts");
const { renderPdf } = await import("../../src/lib/pdf.ts");
type InvoiceView = import("../../src/lib/invoice/types.ts").InvoiceView;

const outDir = join(process.cwd(), "docs/invoice-pdf-samples");
mkdirSync(outDir, { recursive: true });

const seller = {
  name: "شرکت فروشنده نمونه", personKind: "حقوقی", nationalId: "12345678901", economicCode: "41111111111",
  registrationNo: "12345", address: "تهران، خیابان نمونه، پلاک ۱۰", postalCode: "1234567890",
  phone: "02112345678", email: "billing@example.invalid", bankName: "بانک نمونه", accountNo: "1234567890",
  iban: "IR120000000000000000000000", vatRegistered: "", footerNote: "این سند فقط برای تست طراحی است.",
};

const mk = (partial: Partial<InvoiceView>, name: string): InvoiceView => ({
  id: 1,
  number: partial.number ?? "INV-1405-SAMPLE",
  kind: partial.kind ?? "پیش‌فاکتور",
  status: partial.status ?? "صادرشده",
  companyId: 1,
  projectId: null,
  milestoneId: null,
  issueDate: "2025-12-15",
  validDays: 15,
  title: partial.title ?? "عنوان موضوع آزمایشی",
  notes: partial.notes ?? "",
  companyName: "شرکت خریدار نمونه",
  projectName: "",
  lines: partial.lines ?? [],
  deductions: partial.deductions ?? [],
  totals: partial.totals!,
  seller,
  buyer: partial.buyer ?? {
    name: "شرکت خریدار نمونه (سهامی خاص)", nationalId: "98765432109", economicCode: "42222222222",
    registrationNo: "54321", address: "اصفهان، خیابان طولانی نمونه برای تست شکست خط در آدرس، واحد ۵",
    postalCode: "8171234567", phone: "03132345678",
  },
  payments: [],
  pdfPath: "/api/invoice/1?pdf=1",
  sellerSnapshot: seller,
  buyerSnapshot: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
});

const samples: { name: string; inv: InvoiceView }[] = [
  {
    name: "01-single-line-4b",
    inv: mk({
      number: "INV-1405-001",
      lines: [{ id: 1, invoiceId: 1, sort: 0, description: "خدمات پیاده‌سازی — فاز اول", quantity: 1, unitPrice: 4_000_000_000, discount: 0, vat: 0 }],
      totals: { gross: 4_000_000_000, discount: 0, vat: 0, total: 4_000_000_000, deducted: 0, held: 0, payable: 4_000_000_000, paid: 0, remaining: 4_000_000_000 },
    }, "01"),
  },
  {
    name: "02-multi-deduction",
    inv: mk({
      number: "INV-1405-002",
      lines: [
        { id: 1, invoiceId: 1, sort: 0, description: "بهای لایسنس", quantity: 1, unitPrice: 8_000_000_000, discount: 0, vat: 0 },
        { id: 2, invoiceId: 1, sort: 1, description: "بهای خدمات", quantity: 1, unitPrice: 4_000_000_000, discount: 200_000_000, vat: 0 },
      ],
      deductions: [{ id: 1, invoiceId: 1, sort: 0, title: "کسر 5% بیمه ماده 38", amount: 200_000_000, refundable: true }],
      totals: { gross: 12_000_000_000, discount: 200_000_000, vat: 0, total: 11_800_000_000, deducted: 200_000_000, held: 200_000_000, payable: 11_600_000_000, paid: 0, remaining: 11_600_000_000 },
      notes: "موعد پرداخت طبق قرارداد نمونه.\nبهای لایسنس مشمول کسور ماده 38 نیست.",
    }, "02"),
  },
  {
    name: "03-long-desc-partial-buyer",
    inv: mk({
      number: "INV-1405-003",
      buyer: { name: "خریدار", nationalId: "", economicCode: "", registrationNo: "", address: "", postalCode: "", phone: "" },
      lines: Array.from({ length: 18 }, (_, i) => ({
        id: i + 1, invoiceId: 1, sort: i,
        description: `ردیف ${i + 1}: شرح طولانی خدمات برای تست چندصفحه‌ای و نمایش thead تکرارشونده در چاپ — بند ${i + 1}`,
        quantity: 1, unitPrice: 500_000_000, discount: 0, vat: 0,
      })),
      totals: { gross: 9_000_000_000, discount: 0, vat: 0, total: 9_000_000_000, deducted: 0, held: 0, payable: 9_000_000_000, paid: 0, remaining: 9_000_000_000 },
      notes: "",
    }, "03"),
  },
];

for (const { name, inv } of samples) {
  writeFileSync(join(outDir, `${name}.html`), invoicePdfHtml(inv), "utf8");
  const pdf = await renderPdf(invoicePdfHtml(inv));
  writeFileSync(join(outDir, `${name}.pdf`), pdf);
  console.log("wrote", name);
}