"use client";
import { useState } from "react";
import { Copy, LockKeyhole, Plus, UserPlus, UsersRound, X } from "lucide-react";
import { Select } from "./Select";
import { useConfirm } from "./ConfirmDialog";
import { capabilities, type TeamInfo, type Member, type Grant, type Role, type Person } from "@/lib/permissions";
import { digits } from "@/lib/dates";

export async function changeTeam(action: string, payload: unknown) {
  const res = await fetch("/api/team", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "تغییر ذخیره نشد.");
  return result;
}
const checks = Object.entries(capabilities);
const sections = {
  projects: "پروژه‌ها",
  companies: "شرکت‌ها",
  contacts: "مخاطبان",
  tasks: "تسک‌ها",
  time: "کارکرد",
  files: "فایل‌ها",
  contracts: "قراردادها",
  finance: "حساب‌ها",
  payments: "پرداخت‌ها",
  reports: "گزارش‌ها",
  clients: "پورتال مشتری",
  team: "دسترسی‌ها",
};
const blank: Member = { id: 0, name: "", email: "", status: "invited", grants: [{ roleId: 3, projectId: -1 }] };
const status: Record<string, string> = { invited: "در انتظار پذیرش", active: "فعال", disabled: "غیرفعال" };
type Props = { team: TeamInfo; projects: Person[]; companies: Person[]; reload: () => Promise<unknown> };
export function TeamPanel({ team, projects, companies, reload }: Props) {
  const [form, setForm] = useState<Member | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [pick, setPick] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const { ask, dialog } = useConfirm();
  const scopes = [
    { value: "all", label: "تمام راوا و پروژه‌های آینده" },
    ...companies.map((c) => ({ value: "c" + c.id, label: "شرکت · " + c.name + " و پروژه‌های آینده" })),
    ...projects.map((p) => ({ value: "p" + p.id, label: "پروژه · " + p.name })),
  ];
  const scope = (g: Grant) =>
    g.projectId === -1 ? "" : g.projectId ? "p" + g.projectId : g.companyId ? "c" + g.companyId : "all";
  const findRole = (id: number) => team.roles.find((r) => r.id === id);
  const affected = (id: number) => team.users.filter((u) => u.grants.some((g) => g.roleId === id));
  function grant(index: number, g: Grant) {
    if (form) setForm({ ...form, grants: form.grants.map((v, i) => (i === index ? g : v)) });
  }
  async function save(action: string, payload: unknown, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = await changeTeam(action, payload);
      await reload();
      if (action === "role") {
        if (form) grant(pick, { ...form.grants[pick], roleId: data.id });
        setRole(null);
      } else if (action !== "reassign") setForm(null);
      setMessage(action === "reassign" ? digits(data.count) + " تسک واگذار شد" : success);
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا در ذخیره‌سازی");
    } finally {
      setBusy(false);
    }
  }
  function clone(r: Role, index = 0) {
    setPick(index);
    setError("");
    setRole({ ...r, id: 0, builtin: false, name: "", permissions: r.permissions.filter((k) => k !== "team.manage") });
  }
  async function setStatus(u: Member, next: string) {
    if (
      next === "disabled" &&
      !(await ask({
        title: "دسترسی " + u.name + " قطع شود؟",
        description: "نشست‌ها، دعوت و کلید آوا باطل می‌شوند. سابقه کارکرد حفظ می‌شود.",
        confirmLabel: "قطع دسترسی",
        tone: "danger",
      }))
    )
      return;
    await save(
      "status",
      { userId: u.id, status: next },
      next === "resend" ? "دعوت تازه ارسال شد" : "وضعیت حساب تغییر کرد",
    );
  }
  if (!team.manage) return <div className="panel">مدیریت کاربران برای این حساب فعال نیست.</div>;
  const old = role?.id ? findRole(role.id) : null;
  const labels = (keys: string[]) =>
    checks
      .filter(([k]) => keys.includes(k))
      .map(([, v]) => v)
      .join("، ");
  return (
    <section className="team-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">تنظیمات راوا</div>
          <h1>کاربران و نقش‌ها</h1>
          <p>برای هر همکار، نقش و محدوده کاری را جداگانه تعیین کنید.</p>
        </div>
        {!form && !role && (
          <button
            className="button-primary"
            onClick={() => {
              setForm(blank);
              setTarget("");
              setError("");
              setMessage("");
            }}
          >
            <UserPlus size={18} />
            دعوت همکار
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="team-summary">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {role ? (
        <form
          className="panel team-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              old &&
              affected(old.id).length &&
              !(await ask({
                title: "تغییر نقش مشترک ذخیره شود؟",
                description: affected(old.id)
                  .map((u) => u.name)
                  .join("، "),
                confirmLabel: "ذخیره تغییرات",
              }))
            )
              return;
            await save(
              "role",
              { roleId: role.id || undefined, name: role.name, permissions: role.permissions },
              "نقش ذخیره شد",
            );
          }}
        >
          <div className="team-row">
            <h2>{role.id ? "ویرایش نقش" : "نقش مستقل جدید"}</h2>
            <button className="icon-button" aria-label="بازگشت" type="button" onClick={() => setRole(null)}>
              <X size={18} />
            </button>
          </div>
          <label className="field">
            نام نقش
            <input
              required
              maxLength={100}
              value={role.name}
              onChange={(e) => setRole({ ...role, name: e.target.value })}
            />
          </label>
          {Object.entries(sections).map(([section, name]) => (
            <div key={section}>
              <h3>{name}</h3>
              <div className="team-checks">
                {checks
                  .filter(([key]) => key.startsWith(section + "."))
                  .map(([key, title]) => (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={role.permissions.includes(key)}
                        onChange={(e) =>
                          setRole({
                            ...role,
                            permissions: e.target.checked
                              ? [...role.permissions, key]
                              : role.permissions.filter((k) => k !== key),
                          })
                        }
                      />
                      {title}
                    </label>
                  ))}
              </div>
            </div>
          ))}
          <small>مدیریت کاربران فقط با همه مجوزهای کاری و محدوده کل راوا قابل واگذاری است.</small>
          {old && (
            <div className="team-summary">
              افراد تحت تأثیر ‌·{" "}
              {affected(old.id)
                .map((u) => u.name)
                .join("، ") || "هیچ‌کس"}
              <p>افزوده می‌شود ‌· {labels(role.permissions.filter((k) => !old.permissions.includes(k))) || "—"}</p>
              <p>برداشته می‌شود ‌· {labels(old.permissions.filter((k) => !role.permissions.includes(k))) || "—"}</p>
            </div>
          )}
          <div>
            <button className="button-primary" disabled={busy}>
              ذخیره نقش{form ? " و بازگشت به فرم" : ""}
            </button>
          </div>
        </form>
      ) : form ? (
        <form
          className="panel team-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save(
              form.id ? "access" : "invite",
              { userId: form.id, name: form.name, email: form.email, grants: form.grants },
              form.id ? "دسترسی‌ها ذخیره شدند" : "دعوت‌نامه ارسال شد",
            );
          }}
        >
          <div className="team-row">
            <h2>{form.id ? "دسترسی‌های " + form.name : "دعوت همکار"}</h2>
            <button type="button" className="icon-button" aria-label="بستن" onClick={() => setForm(null)}>
              <X size={18} />
            </button>
          </div>
          {!form.id && (
            <div className="form-row">
              <label className="field">
                نام همکار
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="field">
                ایمیل
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </label>
            </div>
          )}
          {form.grants.map((g, i) => {
            const r = findRole(g.roleId);
            return (
              <div key={i} className="team-grant">
                <div className="field">
                  نقش
                  <Select
                    value={String(g.roleId)}
                    options={team.roles.map((r) => ({ value: String(r.id), label: r.name }))}
                    onChange={(v) => grant(i, { ...g, roleId: Number(v) })}
                  />
                </div>
                <div className="field">
                  محدوده
                  <Select
                    searchable
                    placeholder="انتخاب محدوده"
                    value={scope(g)}
                    options={scopes}
                    onChange={(v) =>
                      grant(i, {
                        roleId: g.roleId,
                        companyId: v.startsWith("c") ? Number(v.slice(1)) : null,
                        projectId: v.startsWith("p") ? Number(v.slice(1)) : null,
                      })
                    }
                  />
                </div>
                {r && (
                  <button type="button" className="button-soft" onClick={() => clone(r, i)}>
                    <Copy size={15} />
                    نقش اختصاصی
                  </button>
                )}
                {form.grants.length > 1 && (
                  <button
                    className="icon-button"
                    type="button"
                    aria-label="حذف محدوده"
                    onClick={() => setForm({ ...form, grants: form.grants.filter((_, n) => n !== i) })}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            );
          })}
          <div>
            <button
              type="button"
              className="button-soft"
              onClick={() => setForm({ ...form, grants: [...form.grants, { roleId: 4, projectId: -1 }] })}
            >
              <Plus size={16} />
              افزودن محدوده
            </button>
          </div>
          <div className="team-summary">
            <strong>پیش‌نمایش دسترسی</strong>
            {form.grants.map((g, i) => (
              <details key={i} open>
                <summary>
                  {scopes.find((o) => o.value === scope(g))?.label} ‌· {findRole(g.roleId)?.name}
                </summary>
                {labels(findRole(g.roleId)?.permissions ?? [])}
              </details>
            ))}
            <p>
              <LockKeyhole size={14} /> فضای شخصی دیگران خصوصی می‌ماند. نقش پروژه بر شرکت و نقش شرکت بر دسترسی سراسری
              اولویت دارد.
            </p>
          </div>
          <div>
            <button
              className="button-primary"
              disabled={busy || !form.grants.length || form.grants.some((g) => !scope(g))}
            >
              {form.id ? "ذخیره دسترسی‌ها" : "ارسال دعوت‌نامه"}
            </button>
          </div>
          {!!form.id && (
            <div className="team-grant">
              <div className="field">
                واگذاری کارهای باز به
                <Select
                  value={target}
                  onChange={setTarget}
                  options={team.people
                    .filter((p) => p.id !== form.id)
                    .map((p) => ({ value: String(p.id), label: p.name }))}
                />
              </div>
              <button
                type="button"
                disabled={busy || !target}
                className="button-soft"
                onClick={async () => {
                  if (
                    await ask({
                      title: "همه تسک‌های کاری باز واگذار شوند؟",
                      description: "برای مسئول جدید اعلان ثبت می‌شود.",
                      confirmLabel: "انتقال کارها",
                    })
                  )
                    await save("reassign", { from: form.id, to: Number(target) }, "");
                }}
              >
                انتقال کارها
              </button>
            </div>
          )}
        </form>
      ) : (
        <>
          <div className="panel team-list">
            <h2>
              <UsersRound size={20} /> اعضای تیم · {digits(team.users.length)}
            </h2>
            {team.users.map((u) => (
              <div key={u.id} className="team-row">
                <div>
                  <strong>
                    {u.name}
                    {u.id === team.me.id ? " (شما)" : ""}
                  </strong>
                  <p dir="ltr">{u.email}</p>
                </div>
                <span>{u.id === 1 ? "مالک" : u.grants.map((g) => findRole(g.roleId)?.name).join("، ")}</span>
                <span className="team-tag">{status[u.status]}</span>
                <div className="team-buttons">
                  {u.id !== 1 && u.id !== team.me.id && (
                    <>
                      <button
                        className="button-soft button-sm"
                        onClick={() => {
                          setForm(u);
                          setTarget("");
                          setError("");
                          setMessage("");
                        }}
                      >
                        دسترسی‌ها
                      </button>
                      {u.status === "invited" && (
                        <button
                          type="button"
                          disabled={busy}
                          className="button-soft button-sm"
                          onClick={() => setStatus(u, "resend")}
                        >
                          ارسال مجدد
                        </button>
                      )}
                      <button
                        disabled={busy}
                        className="button-soft button-sm"
                        onClick={() => setStatus(u, u.status === "disabled" ? "active" : "disabled")}
                      >
                        {u.status === "disabled" ? "فعال‌سازی" : u.status === "invited" ? "لغو دعوت" : "قطع دسترسی"}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="panel team-list">
            <h2>نقش‌ها</h2>
            {team.roles.map((r) => (
              <div className="team-row" key={r.id}>
                <details>
                  <summary>
                    {r.name} · {digits(r.permissions.length)} مجوز
                  </summary>
                  <p>{labels(r.permissions)}</p>
                </details>
                <div className="team-buttons">
                  {!r.builtin && !r.permissions.includes("team.manage") && (
                    <button className="button-soft button-sm" onClick={() => setRole(r)}>
                      ویرایش
                    </button>
                  )}
                  <button className="button-soft button-sm" onClick={() => clone(r)}>
                    <Copy size={15} />
                    ساخت از روی نقش
                  </button>
                </div>
              </div>
            ))}
          </div>
          <TeamReview team={team} projects={projects} companies={companies} reload={reload} />
        </>
      )}
      {dialog}
    </section>
  );
}
const reviewTabs = {
  audit: "تغییرات دسترسی",
  task: "مسئول تسک‌های قبلی",
  time: "کارکرد قبلی",
  activity: "یادداشت‌های قدیمی پروژه",
};
const eventLabels: Record<string, string> = {
  "user.invite": "ارسال دعوت",
  "user.resend": "تجدید دعوت",
  "user.active": "فعال‌سازی",
  "user.disabled": "قطع دسترسی",
  "user.access": "تنظیم دسترسی",
  "user.reassign": "واگذاری کارهای باز",
  "role.create": "ساخت نقش",
  "role.update": "ویرایش نقش",
  "review.activity": "انتشار یادداشت پروژه",
  "review.time": "تطبیق کارکرد",
  "review.task": "تطبیق مسئول",
};
type ReviewTab = keyof typeof reviewTabs;
type ReviewRecord = {
  id: number;
  title: string;
  details: string;
  projectId: number | null;
  action: string;
  actorId: number;
  targetId: number;
  source: string;
  at: string;
};
const dateFormat = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
function TeamReview({ team, projects, reload }: Props) {
  const [kind, setKind] = useState<ReviewTab | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [items, setItems] = useState<ReviewRecord[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const { ask, dialog } = useConfirm();
  const person = (id: number) => team.users.find((u) => u.id === id)?.name ?? digits(id);
  async function load(tab: ReviewTab, before?: number) {
    setBusy(true);
    setError("");
    setKind(tab);
    if (!before) {
      setItems([]);
      setChoice({});
      setNext(null);
    }
    try {
      const response = await fetch("/api/team?scope=review&kind=" + tab + "&before=" + (before ?? ""), {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const page = await response.json();
      setItems((prev) => (before ? [...prev, ...page.items] : page.items));
      setNext(page.next);
    } catch {
      setError("دریافت سوابق ممکن نشد.");
    } finally {
      setBusy(false);
    }
  }
  async function resolve(item: ReviewRecord) {
    if (
      kind === "activity" &&
      !(await ask({
        title: "یادداشت در پروژه منتشر شود؟",
        description: "افراد دارای دسترسی به این پروژه می‌توانند متن این یادداشت را ببینند.",
        confirmLabel: "انتشار در پروژه",
      }))
    )
      return;
    setBusy(true);
    setError("");
    try {
      await changeTeam("reconcile", {
        kind,
        recordId: item.id,
        userId: Number(choice[item.id]) || undefined,
        publish: kind === "activity",
      });
      setItems((rows) => rows.filter((r) => r.id !== item.id));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا در ذخیره‌سازی");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel team-list">
      <h2>سوابق و بررسی دسترسی‌ها</h2>
      <div className="team-buttons">
        {(Object.keys(reviewTabs) as ReviewTab[])
          .filter((k) => team.me.id === 1 || k === "audit")
          .map((k) => (
            <button
              type="button"
              disabled={busy}
              key={k}
              className={kind === k ? "button-primary button-sm" : "button-soft button-sm"}
              onClick={() => void load(k)}
            >
              {reviewTabs[k]}
            </button>
          ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {kind && kind !== "audit" && (
        <p>
          {kind === "activity"
            ? "یادداشت‌های این فهرست فقط برای شما قابل مشاهده‌اند. پیش از انتشار در پروژه متن را بررسی کنید."
            : "اتصال به حساب، متن قبلی را حفظ می‌کند و اعلانی برای همکار نمی‌فرستد."}
        </p>
      )}
      {items.map((item) =>
        kind === "audit" ? (
          <div className="team-row" key={item.id}>
            <strong>{person(item.actorId)}</strong>
            <span>
              {eventLabels[item.action] ?? item.action} ·{" "}
              {item.action.startsWith("user.")
                ? person(item.targetId)
                : item.action.startsWith("role.")
                  ? team.roles.find((r) => r.id === item.targetId)?.name
                  : digits(item.targetId)}
            </span>
            <small>
              {dateFormat.format(new Date(item.at))} · {item.source === "mcp" ? "آوا" : "پنل"}
            </small>
          </div>
        ) : (
          <div className="team-row" key={item.id}>
            <div>
              <strong>
                {item.title} · {projects.find((p) => p.id === item.projectId)?.name ?? digits(item.id)}
              </strong>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.details}</p>
            </div>
            <div className="team-buttons">
              {kind !== "activity" && (
                <Select
                  placeholder="انتخاب همکار"
                  searchable
                  options={team.people.map((u) => ({ label: u.name, value: String(u.id) }))}
                  value={choice[item.id] ?? ""}
                  onChange={(v) => setChoice({ ...choice, [item.id]: v })}
                />
              )}
              <button
                className="button-soft button-sm"
                disabled={busy || (kind !== "activity" && !choice[item.id])}
                onClick={() => void resolve(item)}
              >
                {kind === "activity" ? "انتشار در پروژه" : "اتصال به حساب"}
              </button>
            </div>
          </div>
        ),
      )}
      {kind && !items.length && !busy && !error && !next && <p>موردی پیدا نشد.</p>}
      {kind && next && (
        <button type="button" className="button-soft button-sm" disabled={busy} onClick={() => void load(kind, next)}>
          نمایش بیشتر
        </button>
      )}
      {dialog}
    </div>
  );
}
