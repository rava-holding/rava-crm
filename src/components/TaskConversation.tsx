"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, Trash2 } from "lucide-react";
import { Loader } from "@/components/Loader";
import { digits, formatDate } from "@/lib/dates";

type Comment = { id: number; body: string; createdAt: string };

export function TaskConversation({ comments, busy, onSend, onRemove }: {
  comments: Comment[];
  busy: boolean;
  onSend: (body: string) => Promise<boolean>;
  onRemove: (id: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const history = useRef<HTMLDivElement>(null);
  const chronological = [...comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
  const latest = chronological.at(-1)?.id;
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [latest]);

  async function submitDraft() {
    if (!draft.trim() || busy) return;
    if (await onSend(draft.trim())) setDraft("");
  }

  return <section className="task-conversation" aria-labelledby="conversation-heading">
    <div className="conversation-heading">
      <MessageCircle size={17} aria-hidden="true" />
      <h3 id="conversation-heading">گفت‌وگوی داخلی</h3>
      <span className="ts-count">{digits(comments.length)}</span>
    </div>
    <div ref={history} className="conversation-history" role="log" aria-label="پیام‌های تسک">
      {comments.length === 0 && <div className="conversation-empty">هنوز پیامی برای این تسک ثبت نشده است.</div>}
      {chronological.map(comment => <article key={comment.id} className="conversation-message">
        <div className="fc-meta">
          <time dateTime={comment.createdAt}>{formatDate(comment.createdAt, true)} · {new Date(comment.createdAt).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })}</time>
          <button type="button" className="icon-button tiny danger-on-hover" aria-label="حذف پیام" data-tip="حذف پیام" disabled={busy} onClick={() => onRemove(comment.id)}><Trash2 size={14} /></button>
        </div>
        <p>{comment.body}</p>
      </article>)}
    </div>
    <form className="conversation-composer field" onSubmit={e => { e.preventDefault(); void submitDraft(); }}>
      <label htmlFor="task-comment"><span>پیام جدید</span></label>
      <textarea
        id="task-comment"
        rows={3}
        placeholder="یادداشت یا نتیجهٔ پیگیری را بنویسید…"
        value={draft}
        readOnly={busy}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void submitDraft();
          }
        }}
      />
      <div className="composer-foot">
        <span className="composer-hint" aria-hidden="true">ارسال سریع: <kbd dir="ltr">Ctrl+Enter</kbd></span>
        <button className="button-primary" type="submit" disabled={busy || !draft.trim()}>
          {busy ? <Loader size={16} /> : <Send size={15} />}
          ارسال پیام
        </button>
      </div>
    </form>
  </section>;
}
