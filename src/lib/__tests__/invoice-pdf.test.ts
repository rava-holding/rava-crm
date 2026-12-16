import { describe, expect, it } from "vitest";
import { invoicePdfHtml } from "@/lib/invoice/document";
import type { InvoiceView } from "@/lib/invoice/types";

const base: InvoiceView = {
  id: 1,
  number: "INV-1405-001",
  kind: "پیش‌فاکتور",
  status: "پیش‌نویس",
  companyId: 1,
  projectId: null,
  milestoneId: null,
  issueDate: "2025-12-15",
  validDays: 15,
  title: "موضوع آزمایشی",
  notes: "خط اول\nخط دوم",
  companyName: "شرکت نمونه",
  projectName: "",
  lines: [
    { id: 1, invoiceId: 1, sort: 0, description: "خدمات با عدد ۴۰۰۰", quantity: 1, unitPrice: 4_000_000_000, discount: 0, vat: 0 },
  ],
  deductions: [],
  totals: { gross: 4_000_000_000, discount: 0, vat: 0, total: 4_000_000_000, deducted: 0, held: 0, payable: 4_000_000_000, paid: 0, remaining: 4_000_000_000 },
  seller: {
    name: "فروشنده نمونه", personKind: "حقوقی", nationalId: "۱۲۳۴", economicCode: "", registrationNo: "",
    address: "تهران، خیابان ۲۲", postalCode: "۱۲۳۴۵۶۷۸۹۰", phone: "۰۲۱۹۱۲۳۴۵۶۷", email: "a@b.ir",
    bankName: "بانک نمونه", accountNo: "۰۰۱۲۳", iban: "IR120000000000000000000000",
    vatRegistered: "", footerNote: "",
  },
  buyer: { name: "خریدار نمونه", nationalId: "", economicCode: "", registrationNo: "", address: "", postalCode: "", phone: "" },
  payments: [],
  pdfPath: "/api/invoice/1?pdf=1",
  sellerSnapshot: null,
  buyerSnapshot: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
};

describe("invoicePdfHtml", () => {
  it("embeds Vazirmatn and Latin numerals", () => {
    const html = invoicePdfHtml(base);
    expect(html).toContain('font-family:"Vazirmatn"');
    expect(html).toContain("4,000,000,000");
    expect(html).toContain("INV-1405-001");
    expect(html).not.toMatch(/[۰-۹]/);
  });

  it("repeats table header for multipage print", () => {
    const html = invoicePdfHtml(base);
    expect(html).toContain("<thead>");
    expect(html).toContain("مبلغ نهایی");
  });

  it("omits empty buyer fields", () => {
    const html = invoicePdfHtml(base);
    expect(html).not.toContain("کد اقتصادی:</span> <span");
    expect(html).toContain("خریدار نمونه");
  });

  it("includes deduction payable row", () => {
    const inv: InvoiceView = {
      ...base,
      deductions: [{ id: 1, invoiceId: 1, sort: 0, title: "کسر ۵٪", amount: 100, refundable: true }],
      totals: { ...base.totals, deducted: 100, payable: 3_999_999_900, remaining: 3_999_999_900 },
    };
    const html = invoicePdfHtml(inv);
    expect(html).toContain("خالص قابل پرداخت");
    expect(html).toContain("(100)");
  });

  it("includes VAT exemption note when seller not registered", () => {
    const html = invoicePdfHtml(base);
    expect(html).toContain("غیرمشمول مالیات");
  });
});