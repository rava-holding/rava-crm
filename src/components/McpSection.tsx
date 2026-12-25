"use client";

import {useConfirm} from "./ConfirmDialog";
import { Loader } from "@/components/Loader";
import { useEffect, useMemo, useState } from "react";
import { Bot, Check, CircleCheck, Copy, Eye, EyeOff, MessageSquareText, PlugZap, Search, ShieldAlert, Terminal, TriangleAlert, X } from "lucide-react";
import { BRAND } from "@/lib/brand";
import { digits } from "@/lib/dates";
import { normalizeSearch } from "@/lib/tags";

const SERVER_NAME = "rava-crm";

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const el = document.createElement("textarea");
  el.value = text; el.style.position = "fixed"; el.style.opacity = "0";
  document.body.appendChild(el); el.select();
  const ok = document.execCommand("copy");
  el.remove();
  return ok;
}

function CopyButton({ text, label = "کپی", onCopied }: { text: string; label?: string; onCopied: (msg: string) => void }) {
  const [done, setDone] = useState(false);
  return <button type="button" className={`copy-button ${done ? "copied" : ""}`} onClick={async () => {
    if (await copyText(text)) { setDone(true); onCopied("کپی شد"); setTimeout(() => setDone(false), 1800); }
  }}>{done ? <Check size={15} /> : <Copy size={15} />}{done ? "کپی شد" : label}</button>;
}

function CodeBlock({ text, mask, onCopied }: { text: string; mask?: string; onCopied: (msg: string) => void }) {
  return <div className="code-block"><pre dir="ltr">{mask ?? text}</pre><CopyButton text={text} onCopied={onCopied} /></div>;
}

const examples = [
  "با vault_directory عنوان‌های مجاز را فهرست کن و برای افزودن سرویس تازه با vault_request درخواست ثبت بفرست. رمز را در مخزن وارد می‌کنم.",
  "با vault_status بررسی کن مخزن رمز من راه‌اندازی شده یا نه و مسیر ورود را نشان بده.",
  "دریافتی‌های تهاتری را نشان بده و برای ثبت مرجوعی با دلیل از change_received_status استفاده کن.",
  "برای روز من در هر دو فضای کار و شخصی از list_my_day با فضای ALL استفاده کن.",
  "اعلان‌های خوانده‌نشده‌ام را از list_notifications بگیر و تسک‌های واگذارشده به من را نشان بده.",
  "با list_team همکاران پروژه را پیدا کن و قبل از واگذاری تسک، نام همکار و پروژه را با من چک کن.",
  "فهرست افرادی را که یادداشت من را می‌بینند نشان بده. بعد از تأیید من با set_note_shares به‌روزش کن.",
  "امروز چه خبر بود؟ اول list_daily_activity رو با فضای ALL بخون و همه صفحات رو بررسی کن؛ برنامه‌ها رو از فعالیت‌های واقعی جدا کن.",
  "این فعالیت شخصی انجام‌شده رو با log_daily_activity ثبت کن؛ اگر قبلاً در تسک یا یادداشت ثبت شده، تکرارش نکن.",
  "همهٔ تسک‌های باز کار و شخصی رو با workspaceType برابر ALL لیست کن.",
  "کارهای شخصی امروز و «روز من» رو با workspaceType=PERSONAL و scope=my_day لیست کن.",
  "اگه دسته «ورزش» نیست برای کارهای شخصی بسازش؛ بعد تسک «دویدن صبح» رو با همون دسته ثبت کن.",
  "برای تسک شخصی «پرداخت قسط» مبلغ ۱۲ میلیون ریال و یادداشت «وام» بذار؛ تکرار ماهانه شمسی فعال کن.",
  "تسک «ویتامین» رو روزانه تکرار کن و list_followups شخصی رو بزن تا نمونه‌های امروز ساخته بشن.",
  "تسک‌های بدون مشتری که کاندید انتقال به فضای شخصی هستن رو نشون بده و بعد از تایید من منتقلشون کن.",
  "پیگیری‌های امروز و عقب‌افتاده‌ام چیه؟",
  "تسک «ارسال پیشنهاد» رو تا فردا صبح اسنوز کن. یه زیرتسک «بازبینی قیمت» هم براش بساز.",
  "برای «نام مشتری» یه پروژه بساز و برای پنج‌شنبه یه پیگیری «ارسال پیش‌فاکتور» بذار.",
  "جلسه‌ی امروزم با «نام مشتری» رو ثبت کن: [خلاصه‌ی جلسه]. بعد قدم‌های بعدی رو به‌عنوان پیگیری اضافه کن.",
  "وضعیت همه‌ی پروژه‌های در حال انجام رو خلاصه کن و بگو کدوم عقب افتاده.",
  "همه‌ی پروژه‌ها و پیگیری‌های باز شرکت «نام شرکت» رو خلاصه کن.",
  "شرکت «یکتانت» رو بساز و دو تا پروژه‌ش رو زیرش ثبت کن: «...» و «...».",
  "امروز ۳ ساعت روی پروژه‌ی «...» کار کردم و «...» رو انجام دادم؛ ساعتش رو ثبت کن.",
  "امروز ۲ ساعت برای «جریان» روی پروژه‌ی «...» کار کردم؛ با برچسب «جریان» ثبت کن و گزارش هفته رو به تفکیک برچسب نشون بده.",
  "گزارش این هفته‌ی «شرکت» رو پیش‌نمایش بده؛ اگه خوب بود بفرست برای کارفرما.",
  "یه گزارش جامع از همه‌ی کارهای انجام‌شده برای «شرکت» آماده کن و اول فقط برای خودم بفرست.",
  "گزارش ماهانه (یا فصلی) «شرکت» رو پیش‌نمایش بده.",
  "گزارش ماهانه «شرکت» رو با بخش‌بندی بر اساس نوع کار (برچسب «نوع») پیش‌نمایش بده؛ هر بخش جمع ساعت خودش رو داشته باشه.",
  "امروز ۲ ساعت جلسه با سهیل روی پروژه‌ی «...» داشتم؛ با برچسب‌های «درخواست: سهیل» و «نوع: جلسه» ثبت کن.",
  "کارفرما چی تایید کرده یا کامنت گذاشته؟",
  "قرارداد پروژه‌ی «...» رو ۷۰۰ میلیون تومان با سه قسط ۲۰، ۴۵ و ۳۵ درصد ثبت کن و پیش‌فاکتور قسط اول رو بساز.",
  "از «شرکت» امروز ۱۳۸ میلیون تومان بابت پیش‌فاکتور «...» واریز شد؛ ثبتش کن.",
  "مانده‌ی حساب همه‌ی مشتری‌ها رو بگو: کی چقدر باید بده؟",
  "فایل قرارداد «~/Documents/....pdf» رو با دسته‌ی «قرارداد» به پروژه‌ی «...» پیوست کن و هش‌ش رو چک کن.",
  "یه یادداشت داخلی با دستهٔ «تصمیم‌ها» برای این جلسه ثبت کن و پینش کن.",
  "توی کل مدیریت فروش دنبال «قرارداد» بگرد (شرکت‌ها، پروژه‌ها، تسک‌ها و یادداشت‌ها).",
  "ساعت‌های ثبت‌شدهٔ بین ۱۴۰۵-۰۸-۰۱ تا ۱۴۰۵-۰۸-۱۵ رو به تفکیک برچسب بیار.",
  "فهرست آخرین رکوردهای حذف‌شده در گزارش ممیزی (audit log) رو نشون بده.",
];

export function McpSection({ onCopied }: { onCopied: (msg: string) => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [member,setMember]=useState(false);
  const {ask,dialog}=useConfirm();
  const [origin, setOrigin] = useState("");
  const [reveal, setReveal] = useState(false);
  const [exampleQuery, setExampleQuery] = useState("");
  const [copiedExample, setCopiedExample] = useState("");
  const [test, setTest] = useState<{ state: "idle" | "running" | "ok" | "fail"; text?: string }>({ state: "idle" });

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/mcp", { cache: "no-store" }).then(r => r.json()).then(j => {
      if (alive) { setMember(j.owner===false); setToken(j.token || ""); setOrigin(window.location.origin); }
    }).catch(() => alive && setToken(""));
    return () => { alive = false; };
  }, []);

  const filteredExamples = useMemo(() => {
    const q = normalizeSearch(exampleQuery.trim());
    return q ? examples.filter(e => normalizeSearch(e).includes(q)) : examples;
  }, [exampleQuery]);

  if (token === null) return <div className="loading-state"><Loader />در حال آماده‌سازی…</div>;
  const keyActions=member&&<div className="panel team-stack">
    <strong>اتصال شخصی آوا</strong>
    <p>دسترسی آوا تابع نقش شماست. کلید تازه فقط در همین صفحه و تا زمان خروج از آن قابل کپی است.</p>
    <div className="team-buttons">{["rotate","revoke"].map(action=><button className="button-soft" key={action} onClick={async()=>{
      if(!await ask({title:"کلید فعلی باطل شود؟",description:"اتصال‌های قبلی این حساب قطع می‌شوند.",confirmLabel:"ادامه"}))return;
      try{
        const res=await fetch("/api/settings/mcp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action})});
        if(!res.ok)throw new Error();
        setToken((await res.json()).token); setReveal(false);onCopied(action==="rotate"?"کلید جدید ساخته شد":"کلید باطل شد");
      }catch{onCopied("تغییر کلید ممکن نشد");}
    }}>{action==="rotate"?"ساخت کلید جدید":"لغو دسترسی آوا"}</button>)}</div>{dialog}</div>;
  if(!token&&member)return keyActions;
  if (!token) return <div className="error-banner" role="alert"><span className="error-banner-text"><TriangleAlert size={16} aria-hidden="true" />MCP_TOKEN روی سرور تنظیم نشده است.</span></div>;

  const maskToken = (t: string) => (t.length > 10 ? `${t.slice(0, 4)}${"•".repeat(16)}${t.slice(-4)}` : "•".repeat(16));
  const maskedToken = maskToken(token);
  const url = `${origin}/api/mcp/${token}`;
  const bearerUrl = `${origin}/api/mcp`;
  const masked = `${origin}/api/mcp/${maskedToken}`;
  const isLocal = /localhost|127\.0\.0\.1/.test(origin);
  const claudeCode = `claude mcp add --transport http --scope user ${SERVER_NAME} ${url}`;
  const jsonConfig = JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: "http", url } } }, null, 2);
  const bearerJsonConfig = JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: "http", url: bearerUrl, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  const agentPrompt = `می‌خواهم به CRM شخصی‌ام («${BRAND.name}») از طریق MCP وصل شوی.

مشخصات سرور MCP:
- نام: ${SERVER_NAME}
- نوع اتصال: Streamable HTTP (بدون احراز هویت جداگانه؛ توکن داخل آدرس است)
- آدرس: ${url}

لطفاً این سرور را به تنظیمات MCP خودت اضافه کن:
- اگر Claude Code هستی، این دستور را اجرا کن:
  ${claudeCode}
- اگر Cursor، Codex یا ابزار دیگری هستی، آن را با همین نام و آدرس در تنظیمات MCP همان ابزار اضافه کن.

بعد از اتصال، ابزار crm_overview را صدا بزن و خلاصه‌ی وضعیت پروژه‌ها و پیگیری‌ها را به فارسی و با تاریخ شمسی به من بگو.
این آدرس محرمانه است؛ آن را جایی منتشر نکن.`;

  function parseMcpBody(raw: string) {
    const dataLine = raw.split("\n").map(l => l.trim()).filter(l => l.startsWith("data:")).pop();
    return JSON.parse(dataLine ? dataLine.slice(5).trim() : raw);
  }

  async function runTest() {
    setTest({ state: "running" });
    const startedAt = performance.now();
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": "2025-06-18",
    };
    try {
      const initRes = await fetch("/api/mcp", {
        method: "POST",
        headers,
        cache: "no-store",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "rava-crm-self-test", version: "1.0.0" } },
        }),
      });
      if (!initRes.ok) {
        setTest({ state: "fail", text: `خطا در handshake اتصال (HTTP ${initRes.status})` });
        return;
      }
      const initJson = parseMcpBody(await initRes.text());
      if (initJson.error) {
        setTest({ state: "fail", text: `خطای پروتکل: ${initJson.error.message || "نامشخص"}` });
        return;
      }
      const sessionId = initRes.headers.get("mcp-session-id");
      const listRes = await fetch("/api/mcp", {
        method: "POST",
        headers: sessionId ? { ...headers, "mcp-session-id": sessionId } : headers,
        cache: "no-store",
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      });
      if (!listRes.ok) {
        setTest({ state: "fail", text: `دریافت فهرست ابزارها ناموفق بود (HTTP ${listRes.status})` });
        return;
      }
      const listJson = parseMcpBody(await listRes.text());
      const count = listJson.result?.tools?.length ?? 0;
      const version = initJson.result?.serverInfo?.version ? ` · نسخهٔ ${initJson.result.serverInfo.version}` : "";
      const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
      setTest(count
        ? { state: "ok", text: `اتصال سالم است${version} · ${count.toLocaleString("fa-IR")} ابزار فعال · ${elapsedMs.toLocaleString("fa-IR")} میلی‌ثانیه` }
        : { state: "fail", text: "پاسخ نامعتبر از سرور" });
    } catch {
      setTest({ state: "fail", text: "اتصال برقرار نشد" });
    }
  }

  return <>
    {keyActions}
    <div className="team-summary">با آوا می‌توانید اعلان‌های خود را ببینید، کار را به همکار بسپارید و دسترسی خواندن یک یادداشت را مدیریت کنید. دعوت و تغییر نقش به مجوز مدیریت کاربران نیاز دارد.</div>
    <div className="page-heading">
      <div>
        <div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />اتصال هوش مصنوعی</div>
        <h1>MCP</h1><p>برای دفتر مالی ابتدا finance_capabilities را بررسی کن. نمونه درخواست از آوا «مانده نقد و تعهدهای ۳۰ روز آینده دفتر کاری را نشان بده». ثبت سند پس از پیش‌نمایش و تأیید انجام می‌شود. برای پرداخت مستقیم شخصی به شخص ثالث از وجوه کاری از ownerPayment در finance_post استفاده کن؛ این عملیات هزینه شرکت یا واریز به حساب شخصی نیست.</p><p>برای مشاهده اعتبار و مزایای خود از list_benefits استفاده کنید؛ تخصیص و ثبت مصرف فقط با دستور صریح مالک از طریق post_benefit و برگشت با reverse_benefit انجام می‌شود.</p>
        <p>با این اتصال، Claude، ChatGPT یا Cursor پروژه‌ها، مخاطبین، یادداشت‌ها و پیگیری‌ها را می‌خوانند و ثبت می‌کنند.</p>
      </div>
      <div className="heading-actions">
        <button type="button" className="button-secondary" onClick={runTest} disabled={test.state === "running"}>
          {test.state === "running" ? <Loader size={18} /> : <PlugZap size={16} />} آزمایش اتصال
        </button>
      </div>
    </div>
    {test.state === "ok" && <div className="notice notice-success" role="status"><CircleCheck size={17} aria-hidden="true" />{test.text}</div>}
    {test.state === "fail" && <div className="error-banner" role="alert"><span className="error-banner-text"><TriangleAlert size={16} aria-hidden="true" />{test.text}</span></div>}
    {isLocal && <div className="notice notice-warning"><TriangleAlert size={17} aria-hidden="true" />این صفحه روی localhost باز است؛ سرویس‌های ابری هوش مصنوعی فقط به نسخهٔ آنلاین (crm.hrcore.ir) دسترسی دارند.</div>}

    <section className="panel mcp-panel mcp-hero">
      <div className="mcp-panel-head"><div className="mcp-icon" aria-hidden="true"><MessageSquareText size={20} /></div><div><h2>متن آماده برای هوش مصنوعی</h2><p>این متن را کپی کن و به Claude Code، Cursor یا Codex بده تا خودش متصل شود.</p></div><CopyButton text={agentPrompt} label="کپی متن" onCopied={onCopied} /></div>
      <div className="prompt-preview">{(reveal ? agentPrompt : agentPrompt.split(url).join(masked)).split("\n").map((line, i) => <div key={i} dir="auto">{line || "\u00a0"}</div>)}</div>
    </section>

    <section className="panel mcp-panel">
      <div className="mcp-panel-head"><div className="mcp-icon" aria-hidden="true"><PlugZap size={20} /></div><div><h2>آدرس اتصال</h2><p>برای Claude.ai و ChatGPT همین آدرس کافی است.</p></div>
        <button type="button" className="icon-button bordered" aria-label={reveal ? "پنهان کردن توکن" : "نمایش توکن"} aria-pressed={reveal} data-tip={reveal ? "پنهان کردن" : "نمایش"} onClick={() => setReveal(v => !v)}>{reveal ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
      <CodeBlock text={url} mask={reveal ? url : masked} onCopied={onCopied} />
      <div className="mcp-warning"><ShieldAlert size={15} aria-hidden="true" />هر کسی این آدرس را داشته باشد به CRM دسترسی دارد (از جمله حذف نرم رکوردها و ارسال گزارش به کارفرما، هر دو با تأیید دومرحله‌ای). آن را جایی منتشر نکن.</div>
    </section>

    <div className="mcp-grid">
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon" aria-hidden="true"><Bot size={20} /></div><div><h2>Claude</h2><p>وب، دسکتاپ و موبایل</p></div></div>
        <ol className="mcp-steps">
          <li>در claude.ai به <b>Settings ← Connectors</b> برو.</li>
          <li>روی <b>Add custom connector</b> بزن.</li>
          <li>اسم را <code>{BRAND.name}</code> بگذار و آدرس اتصال بالا را در فیلد URL بچسبان.</li>
          <li>در هر گفتگو از منوی ابزارها، اتصال {BRAND.name} را روشن کن.</li>
        </ol>
      </section>
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon" aria-hidden="true"><Bot size={20} /></div><div><h2>ChatGPT</h2><p>اپ دسکتاپ مک یا نسخهٔ وب</p></div></div>
        <h3 className="mcp-subhead">اپ دسکتاپ (Settings ← MCP)</h3>
        <ol className="mcp-steps">
          <li>در فیلد <b>URL</b> فقط آدرس اتصال بالا را بچسبان.</li>
          <li><b>Bearer token env var</b>، <b>Headers</b> و <b>Headers from environment variables</b> را <b>خالی</b> بگذار؛ توکن داخل خود آدرس است.</li>
          <li><b>Save</b> را بزن و در گفتگوی جدید، از منوی ابزارها {BRAND.name} را روشن کن.</li>
        </ol>
        <details className="mcp-alt"><summary>روش جایگزین: آدرس بدون توکن + هدر</summary>
          <p>اگر نمی‌خواهی توکن در آدرس باشد، این آدرس را در URL بگذار و در Headers یک هدر با کلید <code>Authorization</code> و مقدار زیر اضافه کن.</p>
          <CodeBlock text={bearerUrl} onCopied={onCopied} />
          <CodeBlock text={`Bearer ${token}`} mask={reveal ? `Bearer ${token}` : `Bearer ${maskedToken}`} onCopied={onCopied} />
        </details>
        <h3 className="mcp-subhead">نسخهٔ وب (chatgpt.com)</h3>
        <ol className="mcp-steps">
          <li>در <b>Settings ← Apps &amp; Connectors ← Advanced</b> گزینهٔ <b>Developer mode</b> را روشن کن.</li>
          <li>روی <b>Create</b> بزن، آدرس اتصال را در <b>MCP Server URL</b> بگذار و Authentication را <b>No authentication</b> انتخاب کن.</li>
          <li>در گفتگو، از منوی + همین connector را انتخاب کن.</li>
        </ol>
      </section>
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon" aria-hidden="true"><Terminal size={20} /></div><div><h2>Claude Code</h2><p>این دستور را در ترمینال اجرا کن</p></div></div>
        <CodeBlock text={claudeCode} mask={reveal ? claudeCode : claudeCode.replace(url, masked)} onCopied={onCopied} />
      </section>
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon" aria-hidden="true"><Terminal size={20} /></div><div><h2>Cursor و ابزارهای دیگر</h2><p>تنظیمات JSON استاندارد MCP</p></div></div>
        <CodeBlock text={jsonConfig} mask={reveal ? jsonConfig : jsonConfig.replace(url, masked)} onCopied={onCopied} />
        <details className="mcp-alt"><summary>روش پیشنهادی امن‌تر: هدر Authorization (بدون توکن در URL)</summary>
          <CodeBlock text={bearerJsonConfig} mask={reveal ? bearerJsonConfig : bearerJsonConfig.replace(token, maskedToken)} onCopied={onCopied} />
        </details>
      </section>
    </div>

    <section className="panel mcp-panel">
      <div className="mcp-panel-head">
        <div className="mcp-icon" aria-hidden="true"><MessageSquareText size={20} /></div>
        <div><h2>نمونه دستورهای کاربردی ({digits(filteredExamples.length)})</h2><p>روی هر دستور کلیک کنید تا کپی شود</p></div>
        <div className="search-box mcp-search">
          <Search size={15} aria-hidden="true" />
          <input aria-label="جستجو در نمونه دستورها" placeholder="فیلتر نمونه‌ها…" value={exampleQuery} onChange={e => setExampleQuery(e.target.value)} />
          {exampleQuery && <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => setExampleQuery("")}><X size={14} /></button>}
        </div>
      </div>
      {filteredExamples.length ? (
        <div className="example-list">
          {filteredExamples.map(e => (
            <button type="button" key={e} className={copiedExample === e ? "example-copied" : ""} onClick={async () => {
              if (await copyText(e)) {
                setCopiedExample(e);
                onCopied("دستور نمونه کپی شد");
                setTimeout(() => setCopiedExample(curr => (curr === e ? "" : curr)), 1600);
              }
            }}>
              {copiedExample === e ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{e}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state empty-compact"><strong>نمونه‌ای با این عبارت پیدا نشد</strong></div>
      )}
    </section>
  </>;
}

