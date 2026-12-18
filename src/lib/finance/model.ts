export const captions = {
  grantRead: "اجازه مشاهده جمع هزینه و درآمد پروژه",
  revokeRead: "لغو مشاهده جمع هزینه و درآمد",
  bounce: "برگشت چک و ابطال پرداخت در سیستم",
  covered: "دریافت لحاظ‌شده در افتتاحیه",
  archive: "بایگانی حساب",
  account: "ایجاد حساب",
  opening: "مانده افتتاحیه",
  income: "درآمد",
  expense: "هزینه",
  transfer: "انتقال داخلی",
  openingDebt: "بدهی ابتدای دوره",
  loan: "دریافت قرض",
  repay: "بازپرداخت اصل قرض",
  funding: "آورده از شخصی",
  draw: "برداشت به شخصی",
  forecast: "ورودی احتمالی",
  claim: "طلب قطعی",
  bill: "هزینه پرداختنی",
  confirm: "قطعی کردن پیش‌بینی",
  receipt: "ثبت وصول مشتری",
  link: "اتصال پرداخت موجود",
  collect: "دریافت طلب مستقل",
  pay: "پرداخت بدهی",
  barter: "تخصیص تهاتر",
  rule: "کمیسیون بر وصول نقدی",
  commission: "پرداخت سهم معرف",
  recognize: "درآمد تأییدشده پروژه",
  reverse: "برگشت سند",
  close: "بستن دوره",
};
export type Kind = keyof typeof captions;
export const isPrincipal = (kind: Kind) =>
  kind === "loan" || kind === "openingDebt";
export type Book = "PERSONAL" | "BUSINESS";
export type Line = { account: string; amount: string };
export type Payload = {
  title: string;
  amount: string;
  from?: number;
  to?: number;
  target?: number;
  projectId?: number;
  paymentId?: number;
  invoiceId?: number;
  itemId?: number;
  companyId?: number;
  due?: string;
  rate?: number;
  fee?: string;
  settlementDay?: string;
  pair?: boolean;
  memberId?: number;
  category?: string;
  party?: string;
  followupId?: number;
  reference?: string;
};
export type EventRow = {
  id: number;
  kind: Kind;
  book: Book;
  day: string;
  payload: Payload;
  legs: Line[];
  reversalOf: number | null;
};
export function active(rows: EventRow[]) {
  const canceled = new Set(rows.map((e) => e.reversalOf));
  return rows.filter((e) => !e.reversalOf && !canceled.has(e.id));
}
export function summary(rows: EventRow[], today: string) {
  const live = active(rows);
  const totals = new Map<string, bigint>();
  const applied = new Map<number, bigint>();
  const confirmed = new Set<number>();
  for (const e of live) {
    for (const l of e.legs)
      totals.set(
        l.account,
        (totals.get(l.account) ?? BigInt(0)) + BigInt(l.amount),
      );
    const t = e.payload.target;
    if (t && e.kind === "confirm") confirmed.add(t);
    else if (t)
      applied.set(t, (applied.get(t) ?? BigInt(0)) + BigInt(e.payload.amount));
  }
  const sum = (prefix: string) =>
    Array.from(totals).reduce(
      (a, [k, n]) => (k.startsWith(prefix) ? a + n : a),
      BigInt(0),
    );
  const accounts = live
    .filter(
      (e) =>
        e.kind === "account" &&
        !live.some((r) => r.kind === "archive" && r.payload.target === e.id),
    )
    .map((e) => ({
      id: e.id,
      title: e.payload.title,
      balance: String(totals.get("cash:" + e.id) ?? 0),
    }));
  const obligations = live
    .filter((e) =>
      ["claim", "forecast", "bill", "loan", "openingDebt"].includes(e.kind),
    )
    .map((e) => ({
      id: e.id,
      title: e.payload.title,
      party: e.payload.party,
      followupId: e.payload.followupId,
      due: e.payload.due,
      projectId: e.payload.projectId,
      kind: confirmed.has(e.id) ? "claim" : e.kind,
      remaining: String(
        BigInt(e.payload.amount) - (applied.get(e.id) ?? BigInt(0)),
      ),
    }));
  const projects = Array.from(
    new Set(
      live.map((e) => e.payload.projectId).filter((n): n is number => !!n),
    ),
  ).map((id) => {
    const value = (key: string) => totals.get(key + ":" + id) ?? BigInt(0);
    const revenue = -value("revenue"),
      cost = value("expense"),
      fee = value("fee");
    return {
      id,
      revenue: String(revenue),
      cost: String(cost),
      commission: String(fee),
      due: String(-value("owed")),
      result: revenue > 0 ? String(revenue - cost - fee) : null,
      barter: String(-value("barter")),
      received: String(-value("advance") + revenue),
    };
  });
  const byCategory = new Map<string, bigint>();
  for (const e of live)
    if (e.kind === "expense" || e.kind === "bill") {
      const k = e.payload.category ?? "سایر";
      byCategory.set(
        k,
        (byCategory.get(k) ?? BigInt(0)) + BigInt(e.payload.amount),
      );
    }
  const costs = Array.from(byCategory, ([category, amount]) => ({
    category,
    amount: String(amount),
  }));
  const cash = sum("cash:"),
    reserved = -sum("owed:");
  const out = (k: string) =>
    obligations
      .filter((o) => o.kind === k)
      .reduce((a, o) => a + BigInt(o.remaining), BigInt(0));
  const payable = out("bill") + out("loan") + out("openingDebt");
  const plan = [7, 30].map((days) => {
    const end = new Date(Date.parse(today) + days * 86400000)
      .toISOString()
      .slice(0, 10);
    const dated = obligations
      .filter(
        (o) =>
          o.due &&
          o.due <= end &&
          (o.due >= today || o.kind === "bill" || isPrincipal(o.kind)),
      )
      .map((o) => ({ ...o, due: o.due! < today ? today : o.due! }));
    let base = cash - reserved,
      low = base,
      shortage = base < 0 ? today : null,
      stress = base;
    for (const day of [...new Set(dated.map((o) => o.due!))].sort()) {
      for (const o of dated.filter((o) => o.due === day)) {
        const n = BigInt(o.remaining);
        if (o.kind === "bill" || isPrincipal(o.kind)) {
          base -= n;
          stress -= n;
        } else if (day >= today && o.kind === "claim") base += n;
      }
      if (base < low) low = base;
      if (!shortage && base < 0) shortage = day;
    }
    return {
      days,
      end,
      base: String(base),
      low: String(low),
      shortage,
      stress: String(stress),
    };
  });
  return {
    costs,
    cash: String(cash),
    commissionDue: String(reserved),
    free: String(cash - reserved - payable),
    receivable: String(out("claim")),
    forecast: String(out("forecast")),
    payable: String(payable),
    accounts,
    projects,
    obligations,
    plan,
    closed: live
      .filter((e) => e.kind === "close")
      .map((e) => e.day)
      .sort()
      .at(-1),
  };
}
