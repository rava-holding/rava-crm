"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, Trash2 } from "lucide-react";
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
  return <section className="task-conversation" aria-labelledby="conversation-heading">
    <div className="conversation-heading">
      <MessageCircle size={18} />
      <h3 id="conversation-heading">گفت‌وگوی داخلی</h3>
      <span>{digits(comments.length)}</span>
    </div>
    <div ref={history} className="conversation-history" role="log" aria-label="پیام‌های تسک">
      {comments.length === 0 && <p className="conversation-empty">هنوز پیامی برای این تسک ثبت نشده.</p>}
      {chronological.map(comment => <article key={comment.id} className="conversation-message">
        <div className="fc-meta">
          <time dateTime={comment.createdAt}>{formatDate(comment.createdAt, true)} · {new Date(comment.createdAt).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })}</time>
          <button type="button" className="icon-button tiny danger-on-hover" aria-label="حذف پیام" disabled={busy} onClick={() => onRemove(comment.id)}><Trash2 size={14} /></button>
        </div>
        <p>{comment.body}</p>
      </article>)}
    </div>
    <form className="conversation-composer field" onSubmit={async event => {
      event.preventDefault();
      if (draft.trim() && !busy && await onSend(draft.trim())) setDraft("");
    }}>
      <label htmlFor="task-comment">پیام جدید</label>
      <textarea id="task-comment" rows={3} value={draft} readOnly={busy} onChange={event => setDraft(event.target.value)} />
      <button className="button-primary" type="submit" disabled={busy || !draft.trim()}><Send size={15} /> ارسال پیام</button>
    </form>
  </section>;
}
