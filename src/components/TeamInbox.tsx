"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check, CheckCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { digits } from "@/lib/dates";
import { changeTeam } from "./TeamPanel";

type Notice = {
  id: number;
  taskId: number;
  title: string;
  kind: string;
  name: string;
  createdAt: string;
  readAt: string | null;
};
type Inbox = { items: Notice[]; unread: number; latest: number | null; nextBefore: number | null };
const date = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function TeamInbox({ onTask }: { onTask: (id: number) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const [before, setBefore] = useState<number[]>([]);
  const [inbox, setInbox] = useState<Inbox>({ items: [], unread: 0, latest: null, nextBefore: null });
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const requests = useRef(0);
  const load = useCallback(async () => {
    const version = ++requests.current;
    try {
      const response = await fetch(
        "/api/team?scope=notifications&unread=" + Number(unread) + "&before=" + (before.at(-1) ?? ""),
        { cache: "no-store" },
      );
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (version === requests.current) {
        setInbox(data);
        setError("");
      }
    } catch {
      if (version === requests.current) setError("دریافت اعلان‌ها ممکن نشد.");
    }
  }, [unread, before, router]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(refresh, 30000);
    const start = setTimeout(refresh, 0);
    document.addEventListener("visibilitychange", refresh);
    function close(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", outside);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
    };
  }, [load]);
  async function mark(id?: number) {
    try {
      await changeTeam("read", id ? { ids: [id] } : { through: inbox.latest });
      await load();
    } catch {
      setError("وضعیت خواندن ذخیره نشد.");
    }
  }
  return (
    <div ref={ref} className="team-bell">
      <button
        type="button"
        className="icon-button"
        aria-expanded={open}
        aria-label={"اعلان‌ها، " + digits(inbox.unread) + " خوانده‌نشده"}
        onClick={() => {
          setOpen(!open);
          if (!open) {
            setBefore([]);
            setUnread(false);
          }
        }}
      >
        <Bell size={19} />
        {!!inbox.unread && <b>{digits(inbox.unread)}</b>}
      </button>
      {open && (
        <div className="panel team-inbox" role="region" aria-label="اعلان‌های من">
          <div className="team-row">
            <strong>اعلان‌های من</strong>
            <button className="icon-button" onClick={() => setOpen(false)} aria-label="بستن">
              <X size={16} />
            </button>
          </div>
          <div className="team-buttons">
            {[false, true].map((value) => (
              <button
                key={String(value)}
                className={"button-sm " + (unread === value ? "button-primary" : "button-soft")}
                onClick={() => {
                  setUnread(value);
                  setBefore([]);
                }}
              >
                {value ? "خوانده‌نشده" : "همه"}
              </button>
            ))}
            <button className="button-soft button-sm" disabled={!inbox.unread} onClick={() => mark()}>
              <CheckCheck size={15} />
              خواندن همه
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {!inbox.items.length && !error && <p>اعلانی در این بخش ندارید.</p>}
          {inbox.items.map((n) => (
            <div key={n.id} className={"team-row " + (n.readAt ? "" : "team-new")}>
              <button
                className="team-event"
                onClick={async () => {
                  if (await onTask(n.taskId)) {
                    setOpen(false);
                    if (!n.readAt) await mark(n.id);
                  } else {
                    await load();
                    setError("این تسک دیگر در دسترس نیست.");
                  }
                }}
              >
                <strong>{n.title}</strong>
                <span>
                  {n.name} {n.kind === "assigned" ? "این تسک را به شما سپرد." : "این تسک را انجام داد."}
                </span>
                <small>{date.format(new Date(n.createdAt))}</small>
              </button>
              {!n.readAt && (
                <button className="icon-button" aria-label="علامت‌گذاری به عنوان خوانده‌شده" onClick={() => mark(n.id)}>
                  <Check size={16} />
                </button>
              )}
            </div>
          ))}
          <div className="team-buttons">
            {before.length > 0 && (
              <button className="button-soft button-sm" onClick={() => setBefore(before.slice(0, -1))}>
                جدیدتر
              </button>
            )}
            {inbox.nextBefore && (
              <button className="button-soft button-sm" onClick={() => setBefore([...before, inbox.nextBefore!])}>
                قدیمی‌تر
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
