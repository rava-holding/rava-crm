import { expect, it } from "vitest";
import { asStaff, db } from "@/db";
import { companies } from "@/db/schema";
import * as accounting from "@/lib/accounting";
import { remove } from "@/lib/crm";
import { invoiceTotals } from "@/lib/money";

const million = 10_000_000; // IRR per million tomans
const target = process.env.FINANCE_TARGET === "1"; // run separately before package 04

// Use the real staff scope; rollback even a successful test, including seller data.
async function fixture(check: (companyId: number) => Promise<void>) {
  const rollback = new Error("finance fixture rollback");
  try {
    await asStaff({ id: 1, source: "web" }, async () => {
      const [company] = await db.insert(companies).values({ name: "Synthetic finance customer" }).returning();
      await check(company.id);
      throw rollback;
    });
  } catch (e) {
    if (e !== rollback) throw e;
  }
}

async function bill(companyId: number, amount: number, draft = false) {
  return accounting.createInvoice({
    companyId, kind: draft ? "پیش‌فاکتور" : "فاکتور",
    status: draft ? "پیش‌نویس" : "صادرشده",
    lines: [{ description: "Synthetic service", unitPrice: amount * million }],
  });
}

it("F11 keeps refundable hold separate from permanent deductions", () => {
  expect(invoiceTotals([{ quantity: 1, unitPrice: 100, discount: 10, vat: 9 }],
    [{ amount: 5, refundable: true }, { amount: 2, refundable: false }]))
    .toMatchObject({ total: 99, held: 5, payable: 92 });
});

it("F05 separates a draft, issued service and partial receipt", () => fixture(async companyId => {
  await accounting.updateSeller({ name: "Synthetic seller" });
  const before = Buffer.byteLength(JSON.stringify(await accounting.balances(companyId)));
  const advance = await bill(companyId, 120, true);
  await bill(companyId, 30);
  expect((await accounting.balances(companyId))[0]).toMatchObject({
    drafts: 1, received: 0, dueNow: 30 * million,
  });
  await accounting.setInvoiceStatus(advance.id, "صادرشده");
  await accounting.recordPayment({ invoiceId: advance.id, amount: 50 * million });
  expect((await accounting.getInvoice(advance.id)).totals.remaining).toBe(70 * million);
  expect((await accounting.balances(companyId))[0]).toMatchObject({
    received: 50 * million, dueNow: 100 * million,
  });
  const after = Buffer.byteLength(JSON.stringify(await accounting.balances(companyId)));
  if (process.env.FINANCE_PROFILE) console.info("Company balances bytes", { before, after });
}));

it("F12 returned barter reverses effective value without creating cash", () => fixture(async companyId => {
  const item = await accounting.addReceivedItem({ companyId, title: "Synthetic", unitPrice: 40 * million });
  expect((await accounting.balances(companyId))[0]).toMatchObject({ receivedInKind: 40 * million, received: 0 });
  await accounting.changeReceivedStatus(item.id, { status: "returned", reason: "Test return" });
  const [row] = await accounting.listReceivedItems({ companyId });
  expect(row).toMatchObject({ status: "returned", total: 0 });
  expect(await accounting.listPayments({ companyId })).toHaveLength(0);
}));

it("F09 measures cross-invoice netting against the individual open balance", () => fixture(async companyId => {
  await accounting.updateSeller({ name: "Synthetic seller" });
  const first = await bill(companyId, 100);
  const second = await bill(companyId, 30);
  await accounting.recordPayment({ invoiceId: first.id, amount: 120 * million });
  const open = (await accounting.getInvoice(second.id)).totals.remaining;
  expect(open).toBe(30 * million);
  // Characterization only. Replace with equality in package 04.
  expect(open - (await accounting.balances(companyId))[0].dueNow).toBe(target ? 0 : 20 * million);
}));

it("F10 characterizes status after removing the only receipt", () => fixture(async companyId => {
  await accounting.updateSeller({ name: "Synthetic seller" });
  const inv = await bill(companyId, 100);
  const payment = await accounting.recordPayment({ invoiceId: inv.id, amount: 100 * million });
  expect((await accounting.getInvoice(inv.id)).status).toBe("پرداخت‌شده");
  await remove("payment", payment.id);
  await accounting.afterPaymentDeleted(inv.id);
  const reopened = await accounting.getInvoice(inv.id);
  expect(reopened.totals.remaining).toBe(100 * million);
  // Package 04 should instead require صادرشده.
  expect(reopened.status).toBe(target ? "صادرشده" : "پرداخت‌شده");
}));
