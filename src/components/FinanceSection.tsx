"use client";
import { useEffect, useState } from "react";
import { Select } from "./Select";
import { Loader } from "./Loader";
import { JalaliDateInput } from "./JalaliDateInput";
import { todayISO, toJalaliISO } from "@/lib/dates";
import { captions, type Book, type Kind } from "@/lib/finance/model";
import type { report } from "@/lib/finance/service";
import "./finance.css";

type Report = Awaited<ReturnType<typeof report>>;
type Option = { id: number; title: string };
const label = (s: string) => {
  const n = BigInt(s);
  return (
    (n < 0 ? "−" : "") +
    ((n < 0 ? -n : n) / BigInt(10)).toLocaleString("fa-IR") +
    (n % BigInt(10)
      ? "٫" + Number((n < 0 ? -n : n) % BigInt(10)).toLocaleString("fa-IR")
      : "")
  );
};
const digits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[,٬ ]/g, "");
async function load(
  book: Book,
  before?: number,
  pendingBefore?: number,
): Promise<Report> {
  const res = await fetch(
    "/api/finance?book=" +
      book +
      (before ? "&before=" + before : "") +
      (pendingBefore ? "&pendingBefore=" + pendingBefore : ""),
    { cache: "no-store" },
  );
  if (!res.ok) throw Error("دفتر در دسترس نیست یا هنوز فعال نشده است.");
  return res.json();
}
export function FinanceSection({
  workspace,
  projects,
  onSaved,
}: {
  workspace: string;
  projects: { id: number; name: string }[];
  onSaved: () => void;
}) {
  const all = workspace === "ALL",
    personal = workspace === "PERSONAL";
  const book = personal ? "PERSONAL" : "BUSINESS";
  const [masked, hide] = useState(false);
  const [data, set] = useState<Report>(),
    [other, setOther] = useState<Report>(),
    [refresh, bump] = useState(0);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [notice, say] = useState("");
  const [kind, pick] = useState<Kind>("account"),
    [fields, edit] = useState<Record<string, string>>({});
  const [preview, confirm] = useState<{
    body: Record<string, unknown>;
    token: string;
    fee?: string;
    settlementDay?: string;
    lines: { account: string; amount: string }[];
  }>();
  const needsPersonal = all || kind === "funding" || kind === "draw";
  useEffect(() => {
    let active = true;
    Promise.all([load(book), needsPersonal ? load("PERSONAL") : undefined])
      .then(([a, b]) => {
        if (active) {
          set(a);
          setOther(b);
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [book, refresh, needsPersonal]);
  if (!data) return error ? <p role="alert">{error}</p> : <Loader />;
  function change(k: string, v: string) {
    edit({ ...fields, [k]: v });
    confirm(undefined);
    fail("");
    say("");
  }
  function field(k: string, name: string) {
    return (
      <label className="field">
        {name}
        <input
          value={fields[k] ?? ""}
          onChange={(e) => change(k, e.target.value)}
        />
      </label>
    );
  }
  function select(k: string, name: string, opts: Option[]) {
    return (
      <label className="field">
        {name}
        <Select
          value={fields[k] ?? ""}
          onChange={(v) => change(k, v)}
          options={[
            { value: "", label: "انتخاب کنید" },
            ...opts.map((o) => ({
              value: String(o.id),
              label: o.title + " · " + o.id,
            })),
          ]}
          searchable
        />
      </label>
    );
  }
  const show = (...k: Kind[]) => k.includes(kind);
  const targets = data.obligations.filter(
    (o) =>
      BigInt(o.remaining) > 0 &&
      o.kind ===
        (kind === "confirm"
          ? "forecast"
          : kind === "repay"
            ? "loan"
            : kind === "pay"
              ? "bill"
              : "claim"),
  );
  async function send() {
    wait(true);
    fail("");
    say("");
    try {
      const body: Record<string, unknown> = preview
        ? { ...preview.body, confirm_token: preview.token }
        : { book, kind, key: crypto.randomUUID(), day: todayISO() };
      if (!preview)
        for (const [k, v] of Object.entries(fields)) {
          if (!v.trim()) continue;
          if (k === "amount") {
            const n = digits(v);
            if (!/^\d+$/.test(n))
              throw Error("مبلغ را به تومان کامل وارد کنید");
            body.amount = String(BigInt(n) * BigInt(10));
          } else
            body[k] = [
              "title",
              "day",
              "due",
              "reference",
              "party",
              "category",
            ].includes(k)
              ? v
              : Number(digits(v));
        }
      const res = await fetch("/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = await res.json();
      if (!res.ok) {
        confirm(undefined);
        throw Error(out.error || "ثبت انجام نشد");
      }
      if (out.status === "preview") {
        confirm({
          body,
          token: out.confirm_token,
          fee: out.payload.fee,
          settlementDay: out.payload.settlementDay,
          lines: [...out.legs, ...out.second],
        });
        return;
      }
      if (out.status !== "posted") throw Error("وضعیت ثبت نامشخص است");
      say("سند " + out.id + " ثبت شد");
      confirm(undefined);
      edit({});
      set(undefined);
      bump((x) => x + 1);
      onSaved();
    } catch (e) {
      fail(
        e instanceof TypeError
          ? "ارتباط قطع شد. پیش از ایجاد درخواست تازه گردش را بررسی کنید."
          : (e as Error).message,
      );
    } finally {
      wait(false);
    }
  }
  function overview(d: Report) {
    const rows = [
      ["نقد", d.cash],
      ["مطالبات قطعی", d.receivable],
      ["ورودی احتمالی", d.forecast],
      ["بدهی و وام", d.payable],
      ["سهم پرداخت‌نشده", d.commissionDue],
      ["پس از همه تعهدات", d.free],
    ];
    return (
      <article>
        <h2>
          {d.book === "PERSONAL" ? "شخصی" : "کاری"} · {toJalaliISO(d.asOf)}
        </h2>
        <div className="fin-grid">
          {rows.map(([name, value]) => (
            <div key={name}>
              <small>{name}</small>
              <strong>{label(value)}</strong>
            </div>
          ))}
        </div>
        {d.plan.map((x) => (
          <p key={x.days}>
            {x.days} روز آینده · پایه {label(x.base)} · بدون وصول{" "}
            {label(x.stress)}{" "}
            {x.shortage && " · اولین کسری " + toJalaliISO(x.shortage)}
          </p>
        ))}
        <small>
          فقط تعهدهای تاریخ‌دار و ذخیره کمیسیون در پیش‌بینی لحاظ می‌شوند. وصول
          احتمالی یا معوق در پایه نیست.
        </small>
        {d.accounts.map((a) => (
          <p key={a.id}>
            {a.title} · {label(a.balance)}
          </p>
        ))}
      </article>
    );
  }
  if (masked)
    return (
      <section className="finance-page">
        <button onClick={() => hide(false)}>نمایش اطلاعات مالی</button>
      </section>
    );
  return (
    <section className="finance-page" dir="rtl">
      <h1>مدیریت مالی</h1>
      <button onClick={() => hide(true)}>پنهان کردن اطلاعات</button>
      <p>مبلغ‌ها به تومان · دفتر داخلی مالک</p>
      {all && other && (
        <article>
          <h2>
            نقد دو دفتر ·{" "}
            {label(String(BigInt(data.cash) + BigInt(other.cash)))}
          </h2>
          <p>برای ثبت، فضای شخصی یا کاری را انتخاب کنید.</p>
          {overview(other)}
        </article>
      )}
      {overview(data)}
      {!all && data.pending.length > 0 && (
        <article>
          <h2>دریافت‌های قبلی بدون اتصال به دفتر</h2>
          <p>
            پرداخت‌های زیر پیش از تطبیق در نقد دفتر نیستند. برای مبالغ قبلی،
            «دریافت لحاظ‌شده در افتتاحیه» فقط پیوند ایجاد می‌کند و پول به بانک
            اضافه نمی‌کند. برای چک فقط پس از وصول، اتصال پرداخت موجود را با
            تاریخ وصول و کد بانکی ثبت کنید.
          </p>
          {data.pending.map((r) => (
            <p key={r.id}>
              #{r.id} · {toJalaliISO(r.day)} · {r.method} · {label(r.amount)} ·
              پروژه {r.project ?? "نامشخص"}
            </p>
          ))}
          {data.nextPending && (
            <button
              disabled={busy || !!preview}
              onClick={async () => {
                wait(true);
                try {
                  const next = await load(book, undefined, data.nextPending!);
                  set({
                    ...data,
                    pending: [...data.pending, ...next.pending],
                    nextPending: next.nextPending,
                  });
                } catch (e) {
                  fail((e as Error).message);
                } finally {
                  wait(false);
                }
              }}
            >
              پرداخت‌های قدیمی‌تر
            </button>
          )}
        </article>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!all && (
        <>
          <article>
            <h2>ثبت عملیات</h2>
            <fieldset disabled={busy || !!preview}>
              <div className="fin-grid">
                <label className="field">
                  عملیات
                  <Select
                    value={kind}
                    onChange={(v) => {
                      pick(v as Kind);
                      edit({});
                      fail("");
                      say("");
                    }}
                    options={Object.entries(captions)
                      .filter(
                        ([k]) =>
                          !personal ||
                          ![
                            "bounce",
                            "covered",
                            "grantRead",
                            "revokeRead",
                            "funding",
                            "draw",
                            "receipt",
                            "link",
                            "commission",
                            "rule",
                            "barter",
                            "recognize",
                          ].includes(k),
                      )
                      .map(([value, label]) => ({ value, label }))}
                  />
                </label>
                {field("title", kind === "reverse" ? "دلیل برگشت" : "عنوان")}
                <label className="field">
                  تاریخ
                  <JalaliDateInput
                    value={fields.day || todayISO()}
                    onChange={(v) => change("day", v)}
                  />
                </label>
                {!show(
                  "archive",
                  "grantRead",
                  "revokeRead",
                  "rule",
                  "account",
                  "close",
                  "reverse",
                  "confirm",
                ) && field("amount", "مبلغ به تومان")}
                {show("loan", "claim", "forecast", "bill") && (
                  <label className="field">
                    سررسید
                    <JalaliDateInput
                      value={fields.due ?? ""}
                      onChange={(v) => change("due", v)}
                    />
                  </label>
                )}
                {show(
                  "expense",
                  "transfer",
                  "pay",
                  "commission",
                  "repay",
                  "funding",
                  "draw",
                ) &&
                  select(
                    "from",
                    kind === "funding" ? "از حساب شخصی" : "از حساب",
                    kind === "funding"
                      ? (other?.accounts ?? [])
                      : data.accounts,
                  )}
                {show(
                  "covered",
                  "opening",
                  "transfer",
                  "loan",
                  "collect",
                  "income",
                  "link",
                  "receipt",
                  "funding",
                  "draw",
                ) &&
                  select(
                    "to",
                    kind === "draw" ? "به حساب شخصی" : "به حساب",
                    kind === "draw" ? (other?.accounts ?? []) : data.accounts,
                  )}
                {!personal &&
                  show(
                    "covered",
                    "grantRead",
                    "revokeRead",
                    "forecast",
                    "claim",
                    "bill",
                    "expense",
                    "confirm",
                    "rule",
                    "commission",
                    "pay",
                    "receipt",
                    "link",
                    "barter",
                    "recognize",
                  ) &&
                  select(
                    "projectId",
                    "پروژه",
                    projects.map((p) => ({ id: p.id, title: p.name })),
                  )}
                {show(
                  "confirm",
                  "repay",
                  "collect",
                  "pay",
                  "receipt",
                  "barter",
                  "link",
                ) && select("target", "تعهد مرتبط", targets)}
                {show("grantRead", "revokeRead") &&
                  field("memberId", "شناسه عضو دارای دسترسی پروژه")}
                {show("archive") &&
                  select("target", "حساب با مانده صفر", data.accounts)}
                {show(
                  "income",
                  "expense",
                  "bill",
                  "claim",
                  "loan",
                  "forecast",
                ) && field("category", "دسته")}
                {show("claim", "bill", "loan", "forecast", "rule") &&
                  field("party", "طرف حساب")}
                {show("claim", "bill", "loan", "forecast") &&
                  field("followupId", "شناسه پیگیری اختیاری")}
                {show("bounce") &&
                  field(
                    "target",
                    "شماره سند وصول (برای چک وصول‌نشده خالی بگذارید)",
                  )}
                {show("reverse") && field("target", "شماره سند")}
                {show("rule") &&
                  field(
                    "target",
                    "برای تغییر نرخ، شماره آخرین سند قاعده (از امروز)",
                  )}
                {show("rule") &&
                  field("rate", "نرخ از ۱۰٬۰۰۰ · برای ۲۰٪ عدد ۲۰۰۰")}
                {show("covered", "link", "bounce") &&
                  field("paymentId", "شناسه پرداخت قبلی")}
                {show("claim", "receipt") &&
                  !personal &&
                  field("invoiceId", "شناسه فاکتور اختیاری")}
                {show("receipt") && field("reference", "کد پیگیری یکتا")}
                {show("link") &&
                  field("reference", "کد بانکی وصول (فقط برای چک وصول‌شده)")}
                {show("barter") && field("itemId", "شناسه کالای دریافتی")}
              </div>
            </fieldset>
            {preview && (
              <div>
                <p>
                  پیش‌نمایش {captions[kind]} · {fields.title}{" "}
                  {fields.amount && " · " + fields.amount + " تومان"}{" "}
                  {preview.fee && " · سهم معرف " + label(preview.fee)}
                </p>
                {kind === "bounce" && (
                  <p role="alert">
                    پرداخت شماره {fields.paymentId} در سیستم باطل می‌شود. هیچ
                    عملیات بانکی انجام نمی‌شود.
                  </p>
                )}
                {preview.settlementDay && (
                  <p>
                    تاریخ وصول {toJalaliISO(preview.settlementDay)} · تاریخ ثبت{" "}
                    {toJalaliISO(String(preview.body.day))}
                  </p>
                )}
                {preview.lines.map((l, i) => (
                  <p key={i}>
                    <bdi>{l.account}</bdi> · {label(l.amount)}
                  </p>
                ))}
                <button disabled={busy} onClick={() => confirm(undefined)}>
                  بازبینی
                </button>
              </div>
            )}
            <button disabled={busy} onClick={send}>
              {busy
                ? "در حال بررسی"
                : preview
                  ? "تأیید و ثبت سند"
                  : "پیش‌نمایش"}
            </button>
          </article>
          <article>
            <h2>تعهدات و مانده‌ها</h2>
            {data.obligations.map((o) => (
              <p key={o.id}>
                {o.id} · {captions[o.kind]} · {o.title} {o.party} ·{" "}
                {label(o.remaining)} ·{" "}
                {o.due ? toJalaliISO(o.due) : "بدون تاریخ"}
              </p>
            ))}
            {data.projects.map((p) => (
              <p key={p.id}>
                {projects.find((x) => x.id === p.id)?.name} · وصول{" "}
                {label(p.received)} · تهاتر {label(p.barter)} · هزینه{" "}
                {label(p.cost)} · کمیسیون {label(p.commission)} · مانده معرف{" "}
                {label(p.due)} · نتیجه بر اساس اقلام ثبت‌شده{" "}
                {p.result ? label(p.result) : "نامشخص"}
              </p>
            ))}
          </article>
          <article>
            <h2>هزینه‌ها بر اساس دسته</h2>
            {data.costs.length ? (
              data.costs.map((c) => (
                <p key={c.category}>
                  {c.category} · {label(c.amount)}
                </p>
              ))
            ) : (
              <p>هزینه‌ای ثبت نشده است.</p>
            )}
          </article>
          <article>
            <h2>گردش سندها</h2>
            <button
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(data, null, 2)], {
                    type: "application/json",
                  }),
                );
                const a = document.createElement("a");
                a.href = url;
                a.download = book + "-" + data.asOf + ".json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              خروجی خصوصی نمای فعلی و سندهای بارگذاری‌شده
            </button>
            {data.entries.map((e) => (
              <details key={e.id}>
                <summary>
                  {e.id} · {toJalaliISO(e.day)} · {captions[e.kind]} ·{" "}
                  {e.payload.title} {e.payload.category} ·{" "}
                  {label(e.payload.amount)}
                </summary>
                {e.payload.settlementDay && (
                  <p>تاریخ وصول {toJalaliISO(e.payload.settlementDay)}</p>
                )}
                {e.payload.paymentId && (
                  <p>شناسه پرداخت {e.payload.paymentId}</p>
                )}
                {e.payload.rate && (
                  <p>
                    نرخ {e.payload.rate / 100}٪ · {e.payload.party}
                  </p>
                )}
                {e.legs.map((l, i) => (
                  <p key={i}>
                    {l.account} · {label(l.amount)}
                  </p>
                ))}
              </details>
            ))}
            {data.entries.length > 0 && data.entries.length % 50 === 0 && (
              <button
                disabled={busy}
                onClick={async () => {
                  wait(true);
                  try {
                    const next = await load(book, data.entries.at(-1)?.id);
                    if (!next.entries.length) say("پایان دفتر");
                    else
                      set({
                        ...data,
                        entries: data.entries.concat(next.entries),
                      });
                  } catch {
                    fail("خطای دریافت");
                  } finally {
                    wait(false);
                  }
                }}
              >
                گردش قدیمی‌تر
              </button>
            )}
          </article>
        </>
      )}
    </section>
  );
}

export function ScopedFinance() {
  const [rows, set] =
    useState<{ project_id: number; cost: string; revenue: string }[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/finance?view=projects", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v = await r.json();
        if (active) set(v);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, []);
  if (failed) return <p>گزارش در دسترس نیست.</p>;
  if (!rows) return <Loader />;
  return (
    <div className="finance-page">
      <h1>گزارش مجاز پروژه‌ها · تومان</h1>
      {!rows.length && <p>گزارشی به شما اختصاص داده نشده است.</p>}
      {rows.map((r) => (
        <article key={r.project_id}>
          پروژه {r.project_id} · درآمد {label(r.revenue)} · هزینه با کمیسیون{" "}
          {label(r.cost)}
        </article>
      ))}
    </div>
  );
}
