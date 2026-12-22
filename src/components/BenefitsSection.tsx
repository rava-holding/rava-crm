"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Select } from "./Select";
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
    <BenefitWallet key={userId} userId={Number(userId)} owner={owner} />
  </section>;
}
function BenefitWallet({ userId, owner }: { userId: number; owner: boolean }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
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
    request(url).then(data => { if (active) setReport(data); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [url]);
  async function save(action: "post" | "reverse", payload: Record<string, unknown>, message: string) {
    if (busy || posting.current) return;
    posting.current = true;
    if (!await ask({ title: "تأیید تراکنش اعتبار", description: message, tone: "primary", confirmLabel: "ثبت تراکنش" })) { posting.current = false; return; }
    setBusy(true); setError("");
    const signature = JSON.stringify([action, payload]);
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
    try {
      await request("/api/benefits", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload: { ...payload, key: pending.current.key } }) });
      pending.current = null;
      setAmount(""); setDescription(""); setReverseId(null); setReverseDescription("");
      try { setReport(await request(url)); } catch { setError("تراکنش ثبت شد؛ برای مشاهده مانده جدید صفحه را تازه کنید."); }
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در ثبت"); }
    finally { setBusy(false); posting.current = false; }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    const rial = asRial(amount, "تومان");
    if (!rial || !/^[1-9][0-9]{0,17}$/.test(rial) || !source.trim() || !description.trim()) {
      setError("منبع، مبلغ مثبت و شرح را وارد کنید."); return;
    }
    await save("post", { userId, source: source.trim(), kind, amount: rial, day, description: description.trim() },
      (kind === "grant" ? "تخصیص " : "ثبت مصرف ") + money(rial) + " از اعتبار «" + source + "»");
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
  if (!report) return error ? <p role="alert">{error}</p> : <Loader />;
  const manage = owner && report.canManage;
  const reversed = new Set(report.entries.map(e => e.reversalOf).filter(Boolean));
  return <>
    {error && <p role="alert" className="benefit-error">{error}</p>}
    <div className="benefit-wallets">
      {report.totals.map(t => <article key={t.source} className="benefit-card">
        <h2>{t.source}</h2><span className="benefit-muted">اعتبار قابل استفاده</span>
        <strong className="benefit-balance">{money(t.balance)}</strong>
        <div className="benefit-totals"><span>تخصیص: {money(t.granted)}</span><span>مصرف: {money(t.spent)}</span></div>
      </article>)}
      {!report.totals.length && <div className="benefit-card benefit-muted">هنوز اعتباری تخصیص داده نشده است.</div>}
    </div>
    {manage && <form className="benefit-card benefit-form" onSubmit={submit}>
      <h2>ثبت تراکنش</h2>
      <div className="benefit-fields">
        <label>نوع عملیات<Select value={kind} onChange={setKind} options={[{ value: "grant", label: "تخصیص اعتبار" }, { value: "spend", label: "ثبت مصرف انجام‌شده" }]} /></label>
        <label>منبع اعتبار
          {kind === "spend" ? <Select value={source} onChange={setSource} options={report.totals.map(t => ({ value: t.source, label: t.source }))} required /> :
            <input value={source} onChange={e => setSource(e.target.value)} placeholder="مثلاً اعتبار خرید" maxLength={100} required />}
        </label>
        <label>مبلغ (تومان)<input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" required /></label>
        <label>تاریخ<JalaliDateInput value={day} onChange={setDay} /></label>
        <label className="benefit-wide">شرح تراکنش<input value={description} onChange={e => setDescription(e.target.value)} maxLength={300} required /></label>
      </div>
      <button className="button-primary" type="submit" disabled={busy}>ثبت تراکنش</button>
    </form>}
    <div className="benefit-card">
      <h2>تاریخچه تراکنش‌ها</h2>
      {!report.entries.length ? <p className="benefit-muted">هنوز تراکنشی ثبت نشده است.</p> :
      <div className="benefit-table"><table><thead><tr><th>تاریخ</th><th>منبع و شرح</th><th>نوع</th><th>مبلغ</th>{manage && <th>عملیات</th>}</tr></thead>
        <tbody>{report.entries.map(e => <tr key={e.id}>
          <td>{formatDate(e.day)}</td><td><strong>{e.source}</strong><div>{e.description}</div></td>
          <td>{e.reversalOf ? "برگشت تراکنش" : e.kind === "grant" ? "تخصیص" : "مصرف"}</td>
          <td className={e.kind === "grant" ? "benefit-positive" : ""}>{e.kind === "grant" ? "+" : "−"}{money(e.amount)}</td>
          {manage && <td>{!e.reversalOf && !reversed.has(e.id) && <button type="button" className="button-secondary" disabled={busy} onClick={() => { setReverseId(e.id); setReverseDescription(""); }}>برگشت</button>}</td>}
        </tr>)}</tbody></table></div>}
      {manage && reverseId !== null && <form className="benefit-form" onSubmit={e => {
        e.preventDefault(); void save("reverse", { entryId: reverseId, description: reverseDescription.trim(), day: todayISO() }, "برگشت کامل تراکنش انتخاب‌شده");
      }}>
        <label>دلیل برگشت<input required maxLength={300} value={reverseDescription} onChange={e => setReverseDescription(e.target.value)} /></label>
        <div><button className="button-primary" disabled={busy}>تأیید برگشت</button> <button className="button-secondary" type="button" onClick={() => setReverseId(null)}>انصراف</button></div>
      </form>}
      {report.nextBefore && <button className="button-secondary" disabled={busy} onClick={() => void more()}>نمایش بیشتر</button>}
    </div>
    {dialog}
  </>;
}
