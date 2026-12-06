"use client";

import { Loader } from "@/components/Loader";
import { useEffect, useState } from "react";
import { Bot, Check, CircleCheck, Copy, Eye, EyeOff, MessageSquareText, PlugZap, ShieldAlert, Terminal, TriangleAlert } from "lucide-react";
import { BRAND } from "@/lib/brand";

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
];

export function McpSection({ onCopied }: { onCopied: (msg: string) => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [reveal, setReveal] = useState(false);
  const [test, setTest] = useState<{ state: "idle" | "running" | "ok" | "fail"; text?: string }>({ state: "idle" });

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/mcp", { cache: "no-store" }).then(r => r.json()).then(j => {
      if (alive) { setToken(j.token || ""); setOrigin(window.location.origin); }
    }).catch(() => alive && setToken(""));
    return () => { alive = false; };
  }, []);

  if (token === null) return <div className="loading-state"><Loader />در حال آماده‌سازی...</div>;
  if (!token) return <div className="error-banner"><span>MCP_TOKEN روی سرور تنظیم نشده است.</span></div>;

  const url = `${origin}/api/mcp/${token}`;
  const masked = `${origin}/api/mcp/${token.slice(0, 4)}${"•".repeat(16)}${token.slice(-4)}`;
  const isLocal = /localhost|127\.0\.0\.1/.test(origin);
  const claudeCode = `claude mcp add --transport http --scope user ${SERVER_NAME} ${url}`;
  const jsonConfig = JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: "http", url } } }, null, 2);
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

  async function runTest() {
    setTest({ state: "running" });
    try {
      const res = await fetch(`/api/mcp/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      const body = await res.text();
      const json = JSON.parse(body.split("\n").find(l => l.startsWith("data: "))?.slice(6) ?? body);
      const count = json.result?.tools?.length ?? 0;
      setTest(count ? { state: "ok", text: `اتصال سالم است · ${count.toLocaleString("fa-IR")} ابزار فعال` } : { state: "fail", text: "پاسخ نامعتبر از سرور" });
    } catch {
      setTest({ state: "fail", text: "اتصال برقرار نشد" });
    }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">اتصال هوش مصنوعی</div><h1>MCP</h1><p>با این اتصال، Claude یا ChatGPT پروژه‌ها، مخاطبین و پیگیری‌ها را می‌خوانند و ثبت می‌کنند.</p></div>
      <button className="button-secondary" onClick={runTest} disabled={test.state === "running"}>{test.state === "running" ? <Loader size={20} /> : <PlugZap size={16} />} تست اتصال</button>
    </div>
    {test.state === "ok" && <div className="notice notice-success"><CircleCheck size={17} />{test.text}</div>}
    {test.state === "fail" && <div className="error-banner"><span>{test.text}</span></div>}
    {isLocal && <div className="notice notice-warning"><TriangleAlert size={17} />این صفحه روی localhost باز است؛ هوش مصنوعی‌ها فقط به نسخه‌ی آنلاین (crm.dailyrecipeboxx.com) دسترسی دارند.</div>}

    <section className="panel mcp-panel mcp-hero">
      <div className="mcp-panel-head"><div className="mcp-icon"><MessageSquareText size={20} /></div><div><h2>متن آماده برای هوش مصنوعی</h2><p>این متن را کپی کن و به Claude Code، Cursor یا Codex بده تا خودش وصل شود.</p></div><CopyButton text={agentPrompt} label="کپی متن" onCopied={onCopied} /></div>
      <div className="prompt-preview">{(reveal ? agentPrompt : agentPrompt.split(url).join(masked)).split("\n").map((line, i) => <div key={i} dir="auto">{line || "\u00a0"}</div>)}</div>
    </section>

    <section className="panel mcp-panel">
      <div className="mcp-panel-head"><div className="mcp-icon"><PlugZap size={20} /></div><div><h2>آدرس اتصال</h2><p>برای Claude.ai و ChatGPT همین آدرس کافی است.</p></div>
        <button type="button" className="icon-button bordered" data-tip={reveal ? "پنهان کردن" : "نمایش"} onClick={() => setReveal(v => !v)}>{reveal ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
      <CodeBlock text={url} mask={reveal ? url : masked} onCopied={onCopied} />
      <div className="mcp-warning"><ShieldAlert size={15} />هر کسی این آدرس را داشته باشد به CRM دسترسی دارد (از جمله حذف نرم رکوردها با تأیید دومرحله‌ای). آن را جایی منتشر نکن.</div>
    </section>

    <div className="mcp-grid">
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon"><Bot size={20} /></div><div><h2>Claude</h2><p>وب، دسکتاپ و موبایل</p></div></div>
        <ol className="mcp-steps">
          <li>در claude.ai به <b>Settings ← Connectors</b> برو.</li>
          <li>روی <b>Add custom connector</b> بزن.</li>
          <li>اسم را <code>{BRAND.name}</code> بگذار و آدرس اتصال بالا را در فیلد URL بچسبان.</li>
          <li>در هر گفتگو از منوی ابزارها، اتصال {BRAND.name} را روشن کن.</li>
        </ol>
      </section>
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon"><Bot size={20} /></div><div><h2>ChatGPT</h2><p>اپ دسکتاپ مک یا نسخه‌ی وب</p></div></div>
        <h3 className="mcp-subhead">اپ دسکتاپ (Settings ← MCP)</h3>
        <ol className="mcp-steps">
          <li>در فیلد <b>URL</b> فقط آدرس اتصال بالا را بچسبان.</li>
          <li><b>Bearer token env var</b>، <b>Headers</b> و <b>Headers from environment variables</b> را <b>خالی</b> بگذار؛ توکن داخل خود آدرس است. (متن خاکستری MCP_BEARER_TOKEN فقط نمونه است.)</li>
          <li><b>Save</b> را بزن و در گفتگوی جدید، از منوی ابزارها {BRAND.name} را روشن کن.</li>
        </ol>
        <details className="mcp-alt"><summary>روش جایگزین: آدرس بدون توکن + هدر</summary>
          <p>اگر نمی‌خواهی توکن در آدرس باشد: این آدرس را در URL بگذار و در Headers یک هدر با کلید <code>Authorization</code> و مقدار زیر اضافه کن.</p>
          <CodeBlock text={`${origin}/api/mcp`} onCopied={onCopied} />
          <CodeBlock text={`Bearer ${token}`} mask={reveal ? `Bearer ${token}` : `Bearer ${token.slice(0, 4)}${"•".repeat(16)}${token.slice(-4)}`} onCopied={onCopied} />
        </details>
        <h3 className="mcp-subhead">نسخه‌ی وب (chatgpt.com)</h3>
        <ol className="mcp-steps">
          <li>در <b>Settings ← Apps &amp; Connectors ← Advanced</b> گزینه‌ی <b>Developer mode</b> را روشن کن.</li>
          <li>روی <b>Create</b> بزن، آدرس اتصال را در <b>MCP Server URL</b> بگذار و Authentication را <b>No authentication</b> انتخاب کن.</li>
          <li>در گفتگو، از منوی + همین connector را انتخاب کن.</li>
        </ol>
      </section>
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon"><Terminal size={20} /></div><div><h2>Claude Code</h2><p>این دستور را در ترمینال اجرا کن</p></div></div>
        <CodeBlock text={claudeCode} mask={reveal ? claudeCode : claudeCode.replace(url, masked)} onCopied={onCopied} />
      </section>
      <section className="panel mcp-panel">
        <div className="mcp-panel-head"><div className="mcp-icon"><Terminal size={20} /></div><div><h2>Cursor و ابزارهای دیگر</h2><p>تنظیمات JSON استاندارد MCP</p></div></div>
        <CodeBlock text={jsonConfig} mask={reveal ? jsonConfig : jsonConfig.replace(url, masked)} onCopied={onCopied} />
      </section>
    </div>

    <section className="panel mcp-panel">
      <div className="mcp-panel-head"><div className="mcp-icon"><MessageSquareText size={20} /></div><div><h2>بعد از اتصال، این‌ها را امتحان کن</h2><p>روی هر کدام بزنی کپی می‌شود</p></div></div>
      <div className="example-list">{examples.map(e => <button type="button" key={e} onClick={async () => { if (await copyText(e)) onCopied("کپی شد"); }}><Copy size={14} />{e}</button>)}</div>
    </section>
  </>;
}
