"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ComboInput, Select } from "./Select";
import { Loader } from "./Loader";
import { JalaliDateInput } from "./JalaliDateInput";
import { useConfirm } from "./ConfirmDialog";
import { formatDate, todayISO } from "@/lib/dates";
import { asRial, displayAmount } from "@/lib/finance/currency";
import type { listBenefits } from "@/lib/benefits";
import type { TeamInfo } from "@/lib/permissions";
import "./benefits.css";

type Report = Awaited<ReturnType<typeof listBenefits>>;
const money = (amount: string) => displayAmount(amount, "تومان") + " تومان";
async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "خطا در دریافت اطلاعات");
  return result;
}
export function BenefitsSection({ team }: { team: TeamInfo }) {
  const [userId, setUserId] = useState(String(team.me.id));
  const owner = team.me.id === 1;
  return <section className="benefit-section">
    <div><h1>اعتبارات و مزایا</h1><p className="benefit-muted">مانده اعتبار خرید و سابقه تخصیص و مصرف</p></div>
    {owner && <label className="benefit-member">عضو تیم
      <Select value={userId} onChange={setUserId} options={team.users.map(u => ({
        value: String(u.id), label: u.name + (u.status === "active" ? "" : " (غیرفعال)"),
      }))} searchable />
    </label>}
    <BenefitWallet key={userId} userId={Number(userId)} owner={owner}
      active={!owner || team.users.find(u => String(u.id) === userId)?.status === "active"} />
  </section>;
}
function BenefitWallet({ userId, owner, active: memberActive }: { userId: number; owner: boolean; active: boolean }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [attempt, setAttempt] = useState(0);
  const amountInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState("");
  const [kind, setKind] = useState("grant");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [day, setDay] = useState(todayISO);
  const [reverseId, setReverseId] = useState<number | null>(null);
  const [reverseDescription, setReverseDescription] = useState("");
  const posting = useRef(false);
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const { ask, dialog } = useConfirm();
  const url = "/api/benefits?userId=" + userId;
  useEffect(() => {
    let active = true;
    request(url).then(data => { if (active) { setReport(data); setError(""); } })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [url, attempt]);
  async function save(action: "post" | "reverse", payload: Record<string, unknown>, message: string) {
    if (busy || posting.current) return;
    posting.current = true;
    if (!await ask({ title: "تأیید تراکنش اعتبار", description: message, tone: "primary", confirmLabel: "ثبت تراکنش" })) { posting.current = false; return; }
    setBusy(true); setError(""); setSuccess("");
    const signature = JSON.stringify([action, payload]);
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
    try {
      await request("/api/benefits", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload: { ...payload, key: pending.current.key } }) });
      pending.current = null;
      setSuccess("تراکنش ثبت شد.");
      setAmount(""); setDescription(""); setReverseId(null); setReverseDescription("");
      try { setReport(await request(url)); } catch { setError("تراکنش ثبت شد؛ برای مشاهده مانده جدید صفحه را تازه کنید."); }
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در ثبت"); }
    finally { setBusy(false); posting.current = false; }
  }
  const rial = asRial(amount, "تومان");
  const valid = !!rial && /^[1-9][0-9]{0,17}$/.test(rial);
  const balance = report?.totals.find(t => t.source === source.trim())?.balance;
  const overdraft = kind === "spend" && valid && balance !== undefined && BigInt(rial!) > BigInt(balance);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setSuccess("");
    const problem = !source.trim() ? "منبع اعتبار را انتخاب یا وارد کنید."
      : !valid ? "مبلغ را به صورت یک عدد مثبت وارد کنید."
      : overdraft ? "مبلغ مصرف از مانده این اعتبار بیشتر است."
      : !description.trim() ? "شرح تراکنش را وارد کنید." : "";
    setFormError(problem);
    if (problem || !rial) return;
    await save("post", { userId, source: source.trim(), kind, amount: rial, day, description: description.trim() },
      (kind === "grant" ? "تخصیص " : "ثبت مصرف ") + money(rial) + " از اعتبار «" + source + "»");
  }
  function start(nextKind: "grant" | "spend", nextSource: string) {
    setKind(nextKind); setSource(nextSource); setFormError(""); setSuccess("");
    amountInput.current?.focus();
    amountInput.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  async function more() {
    if (!report?.nextBefore || busy) return;
    setBusy(true); setError("");
    try {
      const next: Report = await request(url + "&before=" + report.nextBefore);
      setReport({ ...next, entries: [...report.entries, ...next.entries] });
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در دریافت"); }
    finally { setBusy(false); }
  }
  if (!report) return error ? <div className="benefit-card">
    <p role="alert" className="benefit-error">{error}</p>
    <button type="button" className="button-secondary" onClick={() => { setError(""); setAttempt(n => n + 1); }}>تلاش دوباره</button>
  </div> : <Loader />;
  const manage = owner && report.canManage;
  const canPost = manage && memberActive;
  const reversed = new Set(report.entries.map(e => e.reversalOf).filter(Boolean));
  return <>
    {error && <p role="alert" className="benefit-error">{error}</p>}
    {success && <p role="status" className="benefit-positive">{success}</p>}
    <div className="benefit-wallets">
      {report.totals.map(t => <article key={t.source} className="benefit-card">
        <h2>{t.source}</h2><span className="benefit-muted">اعتبار قابل استفاده</span>
        <strong className="benefit-balance">{money(t.balance)}</strong>
        {BigInt(t.granted) > BigInt(0) && <progress className="benefit-progress" max={100}
          value={Number(BigInt(t.spent) * BigInt(100) / BigInt(t.granted))} aria-label={"درصد مصرف " + t.source} />}
        <div className="benefit-totals"><span>تخصیص: {money(t.granted)}</span><span>مصرف: {money(t.spent)}</span></div>
        {canPost && <div className="benefit-actions">
          <button type="button" className="button-primary" disabled={busy || BigInt(t.balance) <= BigInt(0)} onClick={() => start("spend", t.source)}>ثبت مصرف</button>
          <button type="button" className="button-secondary" disabled={busy} onClick={() => start("grant", t.source)}>افزایش اعتبار</button>
        </div>}
      </article>)}
      {!report.totals.length && <div className="benefit-card benefit-muted">هنوز اعتباری تخصیص داده نشده است.
        {canPost ? " برای شروع، اولین اعتبار را در فرم زیر ثبت کنید." : ""}</div>}
    </div>
    {manage && !memberActive && <p className="benefit-muted">این عضو غیرفعال است و ثبت تراکنش جدید ممکن نیست.</p>}
    {canPost && <form className="benefit-card benefit-form" onSubmit={submit} noValidate>
      <h2>ثبت تراکنش</h2>
      <div className="benefit-fields">
        <label>نوع عملیات<Select value={kind} onChange={v => { setKind(v); setFormError(""); if (v === "spend" && balance === undefined) setSource(report.totals.length === 1 ? report.totals[0].source : ""); }}
          options={[{ value: "grant", label: "تخصیص اعتبار" }, { value: "spend", label: "ثبت مصرف انجام‌شده" }]} /></label>
        <div className="benefit-field"><span>منبع اعتبار</span>
          {kind === "spend" ? <Select ariaLabel="منبع اعتبار" value={source} onChange={setSource} options={report.totals.map(t => ({ value: t.source, label: t.source }))} /> :
            <ComboInput ariaLabel="منبع اعتبار" value={source} onChange={v => setSource(v.slice(0, 100))} suggestions={report.totals.map(t => t.source)} placeholder="مثلاً اعتبار خرید" />}
          {balance !== undefined && <small className="benefit-muted">مانده فعلی: {money(balance)}</small>}
        </div>
        <label>مبلغ (تومان)<input ref={amountInput} value={amount} onChange={e => { setAmount(e.target.value); setFormError(""); }} inputMode="decimal" aria-invalid={overdraft || (!!amount && !valid)} />
          {overdraft ? <small className="benefit-error">بیشتر از مانده اعتبار است.</small>
            : amount && <small className={valid ? "benefit-muted" : "benefit-error"}>{valid ? money(rial!) : "عدد معتبر وارد کنید."}</small>}
        </label>
        <label>تاریخ<JalaliDateInput value={day} onChange={setDay} /></label>
        <label className="benefit-wide">شرح تراکنش<input value={description} onChange={e => { setDescription(e.target.value); setFormError(""); }} maxLength={300} /></label>
      </div>
      {formError && <p role="alert" className="benefit-error">{formError}</p>}
      <button className="button-primary" type="submit" disabled={busy || overdraft}>{busy ? "در حال انجام…" : "ثبت تراکنش"}</button>
    </form>}
    <div className="benefit-card">
      <h2>تاریخچه تراکنش‌ها</h2>
      {manage && reverseId !== null && <form className="benefit-form" onSubmit={e => {
        e.preventDefault(); void save("reverse", { entryId: reverseId, description: reverseDescription.trim(), day: todayISO() }, "برگشت کامل تراکنش انتخاب‌شده");
      }}>
        <label>دلیل برگشت «{report.entries.find(x => x.id === reverseId)?.description}»<input autoFocus required maxLength={300} value={reverseDescription} onChange={e => setReverseDescription(e.target.value)} /></label>
        <div><button className="button-primary" disabled={busy}>تأیید برگشت</button> <button className="button-secondary" type="button" onClick={() => setReverseId(null)}>انصراف</button></div>
      </form>}
      {!report.entries.length ? <p className="benefit-muted">هنوز تراکنشی ثبت نشده است.</p> :
      <div className="benefit-table"><table><thead><tr><th>تاریخ</th><th>منبع و شرح</th><th>نوع</th><th>مبلغ</th>{manage && <th>عملیات</th>}</tr></thead>
        <tbody>{report.entries.map(e => <tr key={e.id} className={reverseId === e.id ? "benefit-selected" : undefined}>
          <td data-label="تاریخ">{formatDate(e.day)}</td><td data-label="منبع و شرح"><strong>{e.source}</strong><div>{e.description}</div></td>
          <td data-label="نوع">{e.reversalOf ? "برگشت تراکنش" : e.kind === "grant" ? "تخصیص" : "مصرف"}{reversed.has(e.id) && <small className="benefit-muted"> (برگشت خورده)</small>}</td>
          <td data-label="مبلغ" className={e.kind === "grant" ? "benefit-positive" : ""}>{e.kind === "grant" ? "+" : "−"}{money(e.amount)}</td>
          {manage && <td data-label="عملیات">{!e.reversalOf && !reversed.has(e.id) && <button type="button" className="button-secondary" disabled={busy} onClick={() => { setReverseId(e.id); setReverseDescription(""); }}>برگشت</button>}</td>}
        </tr>)}</tbody></table></div>}
      {report.nextBefore && <button className="button-secondary" disabled={busy} onClick={() => void more()}>نمایش بیشتر</button>}
    </div>
    {dialog}
  </>;
}
