import { actor, db, Forbidden } from "@/db";
import {
  financeEvents,
  payments,
  receivedItems,
  projects,
  followups,
  staff,
} from "@/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { CrmError, remove } from "../crm";
import { todayISO, normalizeDate } from "../dates";
import {
  argsDigest,
  signConfirm,
  verifyConfirm,
  confirmError,
} from "../confirm";
import { recordPayment, getInvoice } from "../accounting";
import { z } from "zod";
import {
  active,
  summary,
  captions,
  isPrincipal,
  type Book,
  type Kind,
  type EventRow,
  type Line,
  type Payload,
} from "./model";

const id = z.number().int().positive();
const amount = z.string().regex(/^[1-9][0-9]{0,17}$/);
export const input = z
  .object({
    book: z.enum(["BUSINESS", "PERSONAL"]),
    kind: z.enum(Object.keys(captions) as [Kind, ...Kind[]]),
    key: z.string().min(8).max(100),
    title: z.string().trim().min(1).max(150),
    day: z.string(),
    amount: amount.optional(),
    due: z.string().optional(),
    from: id.optional(),
    to: id.optional(),
    target: id.optional(),
    projectId: id.optional(),
    paymentId: id.optional(),
    invoiceId: id.optional(),
    itemId: id.optional(),
    rate: id.max(10000).optional(),
    memberId: id.optional(),
    category: z.string().trim().min(1).max(64).optional(),
    party: z.string().trim().min(1).max(80).optional(),
    followupId: id.optional(),
    reference: z.string().trim().min(1).max(100).optional(),
    confirm_token: z.string().optional(),
  })
  .strict();
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new CrmError(msg);
}
function access() {
  if (actor()?.id !== 1 || process.env.RAVA_FINANCE !== "1")
    throw new Forbidden();
}
export function capabilities() {
  return {
    version: 1,
    canVoidCheque:
      actor()?.source === "web" &&
      actor()?.id === 1 &&
      process.env.RAVA_FINANCE === "1",
    enabled: actor()?.id === 1 && process.env.RAVA_FINANCE === "1",
    currency: "IRR",
    actions: Object.fromEntries(
      Object.entries(captions).filter(
        ([k]) => k !== "bounce" || actor()?.source === "web",
      ),
    ),
  };
}
async function read(book: Book) {
  const rows = await db
    .select({
      id: financeEvents.id,
      book: financeEvents.book,
      kind: financeEvents.kind,
      day: financeEvents.day,
      payload: financeEvents.payload,
      legs: financeEvents.legs,
      reversalOf: financeEvents.reversalOf,
    })
    .from(financeEvents)
    .where(eq(financeEvents.book, book))
    .orderBy(financeEvents.id);
  return rows as EventRow[];
}
export async function report(
  book: Book,
  asOf?: string,
  before?: number,
  pendingBefore?: number,
) {
  access();
  const today = asOf ? normalizeDate(asOf) : todayISO();
  check(today && today <= todayISO(), "تاریخ گزارش معتبر نیست");
  const rows = (await read(book)).filter((e) => e.day <= today);
  const pending =
    book === "BUSINESS" && !before && !asOf
      ? ((
          await db.execute(
            sql`select p.id,p.amount::text as amount,p.project_id as project,p.paid_on as day,p.method from payments p where p.deleted_at is null and p.id < ${pendingBefore ?? 2147483648}::bigint and not exists(select 1 from finance_events e where e.source_key='payments:'||p.id and not exists(select 1 from finance_events r where r.reversal_of=e.id)) order by p.id desc limit 51`,
          )
        ).rows as {
          id: number;
          amount: string;
          project: number | null;
          day: string;
          method: string;
        }[])
      : [];
  return {
    pending: pending.slice(0, 50),
    nextPending: pending.length > 50 ? pending[49].id : null,
    book,
    asOf: today,
    currency: "IRR",
    ...summary(rows, today),
    entries: rows
      .filter((e) => !before || e.id < before)
      .slice(-50)
      .reverse(),
  };
}
export async function write(raw: unknown) {
  access();
  const parsed = input.safeParse(raw);
  check(parsed.success, "اطلاعات سند یا مبلغ ریالی معتبر نیست");
  const { confirm_token, key, book, kind, day: date, ...values } = parsed.data;
  const day = normalizeDate(date);
  check(day && day <= todayISO(), "تاریخ ثبت معتبر نیست");
  const digest = argsDigest({ book, kind, day, ...values });
  await db.execute(sql`select pg_advisory_xact_lock(821007)`);
  const [prior] = await db
    .select()
    .from(financeEvents)
    .where(
      and(eq(financeEvents.book, book), eq(financeEvents.requestKey, key)),
    );
  if (prior) {
    check(prior.digest === digest, "کلید تکراری با اطلاعات متفاوت");
    return { status: "posted", id: prior.id, replayed: true };
  }
  const rows = await read(book),
    live = active(rows),
    state = summary(rows, day);
  check(!state.closed || day > state.closed, "دوره بسته است");
  check(day >= (rows.at(-1)?.day ?? ""), "ثبت باید به ترتیب تاریخ دفتر باشد");
  const { from, to, target, projectId: p } = values;
  const biz = book === "BUSINESS";
  const pair = kind === "funding" || kind === "draw";
  check(
    biz ||
      !(
        p ||
        values.invoiceId ||
        values.paymentId ||
        values.itemId ||
        pair ||
        [
          "receipt",
          "link",
          "barter",
          "commission",
          "rule",
          "recognize",
        ].includes(kind)
      ),
    "این عملیات کاری است",
  );
  const pairedReverse =
    kind === "reverse" && live.find((e) => e.id === target)?.payload.pair;
  const other = pair || pairedReverse ? await read("PERSONAL") : [];
  const personal = summary(other, day);
  if (pair || pairedReverse)
    check(
      day >= (other.at(-1)?.day ?? "") &&
        (!personal.closed || day > personal.closed),
      "تاریخ دفتر شخصی را بررسی کنید",
    );
  const meta = [
    "grantRead",
    "revokeRead",
    "archive",
    "account",
    "rule",
    "confirm",
    "reverse",
    "close",
  ].includes(kind);
  check(meta ? !values.amount : !!values.amount, "مبلغ سند را بررسی کنید");
  const v: Payload = { ...values, amount: values.amount ?? "0" };
  if (values.due) {
    const due = normalizeDate(values.due);
    check(due, "سررسید معتبر نیست");
    v.due = due;
  }
  const n = BigInt(v.amount),
    zero = BigInt(0),
    legs: Line[] = [],
    second: Line[] = [];
  const line = (d: string, c: string, x = n, into = legs) => {
    if (x > zero)
      into.push(
        { account: d, amount: String(x) },
        { account: c, amount: String(-x) },
      );
  };
  function cash(a?: number, personalBook = false) {
    check(
      a && (personalBook ? personal : state).accounts.some((x) => x.id === a),
      "حساب موردنظر پیدا نشد",
    );
    return "cash:" + a;
  }
  check(
    !p ||
      [
        "grantRead",
        "revokeRead",
        "rule",
        "forecast",
        "claim",
        "confirm",
        "receipt",
        "covered",
        "link",
        "expense",
        "bill",
        "pay",
        "commission",
        "barter",
        "recognize",
      ].includes(kind),
    "پروژه با عملیات سازگار نیست",
  );
  check(
    !values.followupId ||
      ["bill", "claim", "loan", "openingDebt", "forecast"].includes(kind),
    "پیگیری فقط روی تعهد قابل ثبت است",
  );
  check(
    !values.due ||
      ["bill", "claim", "loan", "openingDebt", "forecast"].includes(kind),
    "تاریخ سررسید فقط برای تعهد مجاز است",
  );
  check(
    !values.reference || ["receipt", "link"].includes(kind),
    "مرجع فقط برای دریافت جدید یا وصول چک است",
  );
  const project = p ?? 0;
  const original = live.find((e) => e.id === target);
  let source: string | null = null,
    rev: number | null = null;
  if (kind === "draw") {
    const invested = live.reduce(
      (s, e) =>
        s +
        (e.kind === "funding"
          ? BigInt(e.payload.amount)
          : e.kind === "draw"
            ? -BigInt(e.payload.amount)
            : zero),
      zero,
    );
    check(n <= invested, "برداشت بیش از مانده آورده");
  }
  if (p) {
    const [pr] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, p), isNull(projects.deletedAt)));
    check(pr, "پروژه نامعتبر است");
    v.companyId = pr.companyId ?? undefined;
  }
  check(
    !values.paymentId ||
      kind === "bounce" ||
      kind === "link" ||
      kind === "covered",
    "شناسه پرداخت فقط برای تطبیق است",
  );
  check(!values.itemId || kind === "barter", "شناسه تهاتر نامعتبر است");
  check(
    !values.invoiceId || kind === "receipt" || kind === "claim",
    "مرجع فاکتور نامعتبر است",
  );
  check(!values.rate || kind === "rule", "درصد فقط برای قاعده است");
  if (values.invoiceId) {
    const invoice = await getInvoice(values.invoiceId);
    check(
      p &&
        invoice.projectId === p &&
        invoice.status === "صادرشده" &&
        invoice.kind === "فاکتور" &&
        n <= BigInt(invoice.totals.remaining),
      "فاکتور، پروژه یا مانده را بررسی کنید",
    );
    if (kind === "claim") {
      source = "invoices:" + invoice.id;
      check(
        n === BigInt(invoice.totals.remaining),
        "مانده فاکتور باید یکسان باشد",
      );
    }
  }
  if (kind === "grantRead" || kind === "revokeRead") {
    check(
      p && values.memberId && values.memberId !== 1,
      "عضو و پروژه لازم است",
    );
    const [person] = await db
      .select({ id: staff.id })
      .from(staff)
      .where(eq(staff.id, values.memberId));
    check(person, "عضو نامعتبر است");
  } else check(!values.memberId, "شناسه عضو فقط برای دسترسی مجاز است");
  if (kind === "openingDebt") {
    check(v.party, "نام طلبکار الزامی است");
    check(
      !from && !to && !target && !v.category,
      "بدهی ابتدای دوره حساب نقدی، سند مرجع یا دسته هزینه ندارد",
    );
    line("opening", "loan");
  }
  if (values.followupId) {
    const [task] = await db
      .select()
      .from(followups)
      .where(
        and(eq(followups.id, values.followupId), isNull(followups.deletedAt)),
      );
    check(
      task &&
        task.workspaceType === book &&
        (!task.projectId || task.projectId === p),
      "پیگیری سازگار نیست",
    );
    if (kind === "openingDebt") {
      check(!task.isDone && task.status !== "لغوشده", "پیگیری بسته است");
      check(
        task.personalAmountRial == null ||
          BigInt(task.personalAmountRial) === n,
        "مبلغ پیگیری با بدهی متفاوت است",
      );
      check(
        !task.dueDate || task.dueDate === v.due,
        "سررسید را با تاریخ پیگیری یکسان وارد کنید",
      );
    }
    check(
      !live.some((e) => e.payload.followupId === task.id),
      "این پیگیری قبلاً مرتبط شده",
    );
  }
  if (kind === "archive")
    check(
      original?.kind === "account" &&
        state.accounts.some((a) => a.id === target && a.balance === "0"),
      "مانده حساب باید صفر باشد",
    );
  if (
    target &&
    kind !== "bounce" &&
    kind !== "reverse" &&
    kind !== "archive" &&
    kind !== "rule"
  ) {
    const o = state.obligations.find((x) => x.id === target);
    check(
      o && p === o.projectId && BigInt(o.remaining) >= n,
      "تخصیص بیش از مانده یا پروژه نامعتبر",
    );
    check(
      kind === "repay"
        ? isPrincipal(o.kind)
        : (
            {
              confirm: "forecast",
              pay: "bill",

              collect: "claim",
              receipt: "claim",
              link: "claim",
              barter: "claim",
            } as Record<string, string>
          )[kind] === o.kind,
      "نوع تعهد ناسازگار است",
    );
    if (original?.payload.invoiceId)
      check(
        kind === "link" || values.invoiceId === original.payload.invoiceId,
        "فاکتور تعهد متفاوت است",
      );
  }
  if (
    ["confirm", "pay", "repay", "collect", "reverse", "barter"].includes(kind)
  )
    check(target, "سند مرجع لازم است");
  if (kind === "account")
    check(!state.accounts.some((a) => a.title === v.title), "حساب تکراری");
  if (kind === "opening") {
    const a = cash(to);
    check(
      !live.some((e) => e.legs.some((l) => l.account === a)),
      "حساب دارای گردش است",
    );
    line(a, "opening");
  }
  if (kind === "income") {
    check(!p, "برای وصول مشتری از مسیر وصول استفاده کنید");
    line(cash(to), "income");
  }
  if (kind === "expense") line("expense:" + project, cash(from));
  if (kind === "transfer") {
    check(from !== to, "حساب‌ها یکسان‌اند");
    line(cash(to), cash(from));
  }
  if (kind === "funding") {
    line(cash(to), "capital");
    line("investment", cash(from, true), n, second);
  }
  if (kind === "draw") {
    line("capital", cash(from));
    line(cash(to, true), "investment", n, second);
  }
  if (kind === "loan") line(cash(to), "loan");
  if (kind === "repay") line("loan", cash(from));
  if (kind === "bill") line("expense:" + project, "bills");
  if (kind === "pay") line("bills", cash(from));
  if (kind === "collect") {
    check(!p, "از مسیر وصول مشتری استفاده کنید");
    line(cash(to), "income");
  }
  let matchedItem: typeof receivedItems.$inferSelect | undefined;
  if (kind === "barter") {
    check(p && values.itemId, "پروژه و شناسه تهاتر لازم است");
    const [item] = await db
      .select()
      .from(receivedItems)
      .where(
        and(
          eq(receivedItems.id, values.itemId),
          isNull(receivedItems.deletedAt),
        ),
      )
      .for("update");
    check(
      item &&
        item.projectId === p &&
        item.receivedOn === day &&
        (item.statusHistory.at(-1)?.status ?? "received") === "received" &&
        BigInt(item.quantity) * BigInt(item.unitPrice) === n,
      "تهاتر معتبر نیست",
    );
    matchedItem = item;
    source = "received_items:" + item.id;
    line("goods", "barter:" + p);
  }
  if (kind === "rule") {
    check(p && values.rate, "پروژه و نرخ برحسب یک ده‌هزارم لازم است");
    const previous = live
      .filter((e) => e.kind === "rule" && e.payload.projectId === p)
      .at(-1);
    check(
      previous?.id === target,
      "برای تغییر نرخ شماره آخرین سند قاعده را وارد کنید",
    );
    if (previous) {
      check(
        day === todayISO() && previous.payload.rate !== values.rate,
        "تغییر نرخ از امروز و فقط با نرخ متفاوت مجاز است",
      );
      check(
        previous.payload.party === values.party,
        "طرف حساب قاعده نباید تغییر کند",
      );
    }
  }
  let matchedPayment: typeof payments.$inferSelect | undefined;
  if (kind === "covered") {
    check(values.paymentId && biz && to, "حساب کاری و شناسه پرداخت لازم است");
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, values.paymentId), isNull(payments.deletedAt)))
      .for("update");
    check(
      pay &&
        pay.method !== "چک" &&
        pay.projectId === (p ?? null) &&
        BigInt(pay.amount) === n &&
        live.some(
          (e) =>
            e.kind === "opening" && e.payload.to === to && e.day >= pay.paidOn,
        ),
      "وصول یا مانده افتتاحیه تطبیق ندارد",
    );
    matchedPayment = pay;
    v.settlementDay = pay.paidOn;
    source = "payments:" + pay.id;
  }
  if (kind === "receipt" || kind === "link") {
    if (v.invoiceId)
      check(
        !live.some(
          (e) =>
            e.kind === "claim" &&
            e.payload.invoiceId === v.invoiceId &&
            e.id !== target,
        ),
        "تعهد مرتبط با فاکتور را انتخاب کنید",
      );
    check(p && v.companyId, "پروژه مشتری لازم است");
    if (kind === "link") {
      check(values.paymentId, "شناسه پرداخت لازم است");
      const [pay] = await db
        .select()
        .from(payments)
        .where(
          and(eq(payments.id, values.paymentId), isNull(payments.deletedAt)),
        )
        .for("update");
      check(
        pay &&
          pay.projectId === p &&
          pay.companyId === v.companyId &&
          (pay.method === "چک"
            ? !!v.reference && pay.paidOn <= day
            : !v.reference && pay.paidOn <= day) &&
          BigInt(pay.amount) === n &&
          (!original?.payload.invoiceId ||
            pay.invoiceId === original.payload.invoiceId),
        "پرداخت منطبق پیدا نشد",
      );
      check(
        !live.some(
          (e) =>
            e.kind === "claim" &&
            e.payload.invoiceId &&
            e.payload.invoiceId === pay.invoiceId &&
            e.id !== target,
        ),
        "تعهد مرتبط با فاکتور را انتخاب کنید",
      );
      matchedPayment = pay;
      v.settlementDay = pay.method === "چک" ? day : pay.paidOn;
      check(
        !state.closed || v.settlementDay > state.closed,
        "وصول در دوره بسته است",
      );
      check(
        !live.some(
          (e) =>
            e.kind === "opening" &&
            e.payload.to === to &&
            e.day > v.settlementDay!,
        ),
        "وصول پیش از افتتاحیه است. پوشش در مانده افتتاحیه را بررسی کنید",
      );
      if (pay.method === "چک") {
        check(
          v.reference !== pay.reference,
          "کد وصول بانکی باید با شماره چک متفاوت باشد",
        );
        const [duplicate] = await db
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(
              eq(payments.reference, v.reference!),
              isNull(payments.deletedAt),
            ),
          )
          .limit(1);
        check(!duplicate, "این کد قبلاً در پرداخت‌ها ثبت شده است");
      }
      source = "payments:" + pay.id;
    } else {
      check(
        v.reference && Number.isSafeInteger(Number(n)),
        "کد پیگیری و مبلغ معتبر الزامی است",
      );
      const found = await db
        .select({ id: payments.id })
        .from(payments)
        .where(
          and(eq(payments.reference, v.reference), isNull(payments.deletedAt)),
        );
      check(
        !found.length,
        "این دریافت وجود دارد. از اتصال پرداخت استفاده کنید",
      );
    }
    if (v.reference)
      check(
        !live.some((e) => e.payload.reference === v.reference),
        "کد وصول تکراری است",
      );
    line(cash(to), "advance:" + p);
    const rules = live
      .filter((e) => e.kind === "rule" && e.payload.projectId === p)
      .reverse();
    const effective = (date: string, id: number) =>
      rules.find((r) => r.day <= date && r.id < id);
    const rule = effective(v.settlementDay ?? day, Infinity);
    if (rule) {
      const total = live
        .filter(
          (e) =>
            e.payload.projectId === p &&
            ["link", "receipt"].includes(e.kind) &&
            effective(e.payload.settlementDay ?? e.day, e.id)?.id === rule.id,
        )
        .reduce((a, e) => a + BigInt(e.payload.amount), zero);
      const accrued = (x: bigint) =>
        (x * BigInt(rule.payload.rate!) + BigInt(5000)) / BigInt(10000);
      const fee = accrued(total + n) - accrued(total);
      v.fee = String(fee);
      line("fee:" + p, "owed:" + p, fee);
    }
  }
  if (kind === "commission" || kind === "recognize") {
    const pr = state.projects.find((x) => x.id === p);
    check(
      pr &&
        n <=
          (kind === "commission"
            ? BigInt(pr.due)
            : BigInt(pr.received) - BigInt(pr.revenue)),
      "بیشتر از مانده پروژه",
    );
    if (kind === "commission") line("owed:" + p, cash(from));
    else line("advance:" + p, "revenue:" + p);
  }
  if (kind === "bounce") {
    check(
      biz && values.paymentId && actor()?.source === "web",
      "برگشت چک فقط از وب دفتر کاری مجاز است",
    );
    const [pay] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, values.paymentId), isNull(payments.deletedAt)))
      .for("update");
    check(
      pay &&
        pay.method === "چک" &&
        pay.paidOn <= day &&
        BigInt(pay.amount) === n,
      "چک یا مبلغ نامعتبر است",
    );
    const link = live.find(
      (e) => e.kind === "link" && e.payload.paymentId === pay.id,
    );
    check(link?.id === target, "شماره سند وصول چک را بررسی کنید");
    matchedPayment = pay;
    v.projectId = pay.projectId ?? undefined;
    v.invoiceId = pay.invoiceId ?? undefined;
    v.companyId = pay.companyId;
  }
  if (kind === "reverse" || (kind === "bounce" && target)) {
    if (original?.kind === "opening")
      check(
        !live.some(
          (e) => e.kind === "covered" && e.payload.to === original.payload.to,
        ),
        "ابتدا تطبیق افتتاحیه را برگردانید",
      );
    if (original?.kind === "receipt")
      check(actor()?.source === "web", "برگشت دریافت مشتری فقط در وب مجاز است");
    check(
      original &&
        (!original.payload.pair || biz) &&
        !["bounce", "close", "grantRead", "revokeRead"].includes(
          original.kind,
        ) &&
        !pair,
      "برگشت مجاز نیست",
    );
    check(
      !live.some(
        (e) =>
          e.id > original.id &&
          (e.payload.target === target ||
            (!["grantRead", "revokeRead"].includes(e.kind) &&
              e.payload.projectId &&
              e.payload.projectId === original.payload.projectId &&
              ["receipt", "link", "rule", "commission", "recognize"].includes(
                original.kind,
              ) &&
              ["receipt", "link", "rule", "commission", "recognize"].includes(
                e.kind,
              )) ||
            e.payload.from === target ||
            e.payload.to === target),
      ),
      "ابتدا وابستگی‌های بعدی را بررسی کنید",
    );
    rev = original.id;
    if (pairedReverse) {
      const capital = live
        .filter((e) => e.id !== rev)
        .reduce(
          (s, e) =>
            s +
            (e.kind === "funding"
              ? BigInt(e.payload.amount)
              : e.kind === "draw"
                ? -BigInt(e.payload.amount)
                : zero),
          zero,
        );
      check(capital >= zero, "ابتدا برداشت سرمایه را اصلاح کنید");
      const [match] = await db
        .select()
        .from(financeEvents)
        .where(
          and(
            eq(financeEvents.book, "PERSONAL"),
            eq(financeEvents.requestKey, "pair:" + rev),
          ),
        );
      check(match, "سند متناظر پیدا نشد");
      for (const l of match.legs as Line[])
        second.push({ account: l.account, amount: String(-BigInt(l.amount)) });
    }
    for (const l of original.legs)
      legs.push({ account: l.account, amount: String(-BigInt(l.amount)) });
  }
  if (source)
    check(
      !live.some(
        (e) =>
          source === "payments:" + e.payload.paymentId ||
          source === "received_items:" + e.payload.itemId ||
          source === "invoices:" + e.payload.invoiceId,
      ),
      "منبع قبلاً ثبت شده",
    );
  for (const [list, s] of [
    [legs, state],
    [second, personal],
  ] as const)
    for (const l of list)
      if (l.account.startsWith("cash:") && BigInt(l.amount) < zero)
        check(
          BigInt(
            s.accounts.find((a) => "cash:" + a.id === l.account)!.balance,
          ) >= -BigInt(l.amount),
          "موجودی کافی نیست",
        );
  const proof = {
    key,
    digest,
    matchedPayment,
    matchedItem,
    last: rows.at(-1)?.id ?? 0,
    other: other.at(-1)?.id ?? 0,
    legs,
    second,
  };
  if (!confirm_token)
    return {
      status: "preview",
      reverses: rev ? original?.payload : undefined,
      kind,
      book,
      day,
      payload: v,
      legs,
      second,
      confirm_token: signConfirm("finance_post", proof),
    };
  const valid = await verifyConfirm("finance_post", proof, confirm_token);
  if (valid !== "ok") throw new CrmError(confirmError(valid));
  if (kind === "receipt") {
    const pay = await recordPayment({
      companyId: v.companyId,
      projectId: p,
      invoiceId: v.invoiceId,
      amount: Number(n),
      paidOn: day,
      reference: v.reference,
    });
    v.paymentId = pay.id;
    source = "payments:" + pay.id;
  }
  const row = {
    book,
    actorId: 1,
    requestKey: key,
    digest,
    kind,
    day,
    payload: { ...v, pair },
    legs,
    sourceKey: source,
    reversalOf: rev,
  };
  const [saved] = await db
    .insert(financeEvents)
    .values(row)
    .returning({ id: financeEvents.id });
  if (
    kind === "reverse" &&
    original?.kind === "receipt" &&
    original.payload.paymentId
  )
    await remove("payment", original.payload.paymentId);
  if (kind === "bounce") await remove("payment", values.paymentId!);
  if (pairedReverse) {
    const [mate] = await db
      .select()
      .from(financeEvents)
      .where(
        and(
          eq(financeEvents.book, "PERSONAL"),
          eq(financeEvents.requestKey, "pair:" + rev),
        ),
      );
    await db.insert(financeEvents).values({
      ...row,
      book: "PERSONAL",
      payload: { title: v.title, amount: "0" },
      reversalOf: mate.id,
      legs: second,
      requestKey: "pair:" + saved.id,
    });
  }
  if (pair)
    await db.insert(financeEvents).values({
      ...row,
      book: "PERSONAL",
      payload: { title: v.title, amount: v.amount, pair: true },
      legs: second,
      requestKey: "pair:" + saved.id,
    });
  return { status: "posted", id: saved.id, book, payload: v, replayed: false };
}
export async function lookup(book: Book, key: string) {
  access();
  const [row] = await db
    .select({
      id: financeEvents.id,
      day: financeEvents.day,
      kind: financeEvents.kind,
      payload: financeEvents.payload,
    })
    .from(financeEvents)
    .where(
      and(eq(financeEvents.book, book), eq(financeEvents.requestKey, key)),
    );
  return row ? { status: "posted", ...row } : { status: "not_found" };
}

export async function allowedTotals() {
  if (!actor() || process.env.RAVA_FINANCE !== "1") throw new Forbidden();
  return (
    await db.execute(
      sql`select project_id, revenue::text,cost::text from crm_scope.finance_project_totals order by project_id`,
    )
  ).rows;
}
