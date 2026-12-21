"use client";
import { useEffect, useState, useCallback } from "react";
import type { Bridge, VaultRequest } from "@/lib/vault-bridge";
import {
  collectApproved,
  connectVault,
  openSubmission,
  seal,
  unlock,
  type Entry,
  type Snapshot,
} from "@/lib/vault-crypto";
import styles from "./vault.module.css";

const headers = { "x-rava-vault": "1" };
type Session = Awaited<ReturnType<typeof unlock>>;
export default function Vault() {
  const [version, setVersion] = useState(0);
  const lock = useCallback(() => setVersion((v) => v + 1), []);
  return <VaultView key={version} lock={lock} />;
}
function VaultView({ lock }: { lock: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [session, setSession] = useState<Session>();
  const [bridge, setBridge] = useState<Bridge>();
  const [proposal, setProposal] = useState<{
    request: VaultRequest;
    entry: Entry;
  }>();
  const [editing, setEditing] = useState<number>();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    function reset() {
      clearTimeout(timer);
      if (!session) return;
      timer = setTimeout(lock, 120000);
    }
    function hide() {
      if (document.hidden) lock();
    }
    window.addEventListener("pagehide", lock);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("keydown", reset);
    window.addEventListener("pointerdown", reset);
    reset();
    const controller = new AbortController();
    if (!session)
      fetch("/api/vault", {
        headers,
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          setSnapshot(await r.json());
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setMessage("مخزن در دسترس نیست. ورود با حساب مالک الزامی است.");
        });
    return () => {
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("pagehide", lock);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("keydown", reset);
      window.removeEventListener("pointerdown", reset);
    };
  }, [lock, session]);

  function edit(index?: number) {
    setShow(false);
    setEditing(index);
    setProposal(undefined);
    setMessage("");
  }
  async function save(
    current: Session,
    entries: Entry[],
    config: Bridge | null | undefined = bridge,
    resolve?: string,
    imported?: string[],
  ) {
    const box = await seal(current, entries);
    const revision = current.revision;
    const r = await fetch("/api/vault", {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        revision,
        box,
        token: imported ? config?.token : bridge?.token,
        imported,
        resolve,
        bridge: config
          ? {
              publicKey: config.publicKey,
              wrapped: config.wrapped,
              labels: config.labels.filter(
                (label) =>
                  entries.filter((e) => e.label === label).length === 1,
              ),
            }
          : undefined,
      }),
    });
    if (!r.ok) {
      setMessage(
        r.status === 409
          ? "نسخه تغییر کرده است. صفحه را دوباره باز کنید."
          : "ذخیره انجام نشد. اتصال و حجم مخزن را بررسی کنید.",
      );
      return;
    }
    if (config) {
      const result = await r.json();
      setBridge({
        ...config,
        token: result.token,
        pending: config.pending.filter(
          (req) => req.token !== resolve && !imported?.includes(req.token),
        ),
      });
    } else setBridge(undefined);
    setSession({ ...current, entries, revision: revision + 1 });
    edit();
    setMessage(imported ? "رمزهای تأییدشده در چت ذخیره شدند." : "ذخیره شد.");
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch {
      setMessage(
        "عملیات ناموفق بود. رمز اصلی، اتصال و سلامت داده را بررسی کنید.",
      );
    } finally {
      setBusy(false);
    }
  }
  const localOnly =
    proposal?.request.action === "view" ||
    proposal?.request.action === "delete";
  const item =
    proposal?.entry ??
    (editing === undefined ? undefined : session?.entries[editing]);
  async function review(current: Session, config: Bridge, req: VaultRequest) {
    const index = current.entries.findIndex((e) => e.label === req.label);
    if (
      req.action === "add"
        ? index !== -1
        : index === -1 || !config.labels.includes(req.label)
    ) {
      setMessage("عنوان تکراری یا دسترسی لغو شده است. درخواست را رد کنید.");
      return;
    }
    const entry = req.sealed
      ? await openSubmission(current.key, config, req)
      : (current.entries[index] ?? {
          label: req.label,
          login: "",
          password: "",
        });
    edit(index < 0 ? current.entries.length : index);
    setProposal({ entry, request: req });
  }
  return (
    <main className={styles.vault}>
      <section className="panel">
        <a href="/">بازگشت به مدیریت فروش</a>
        <h1>مخزن رمز آوا</h1>
        <p>
          قفل خودکار پس از دو دقیقه بی‌فعالیتی یا خروج از برگه. رمزها را در چت
          وارد نکنید.
        </p>
        {session ? (
          <>
            <button type="button" onClick={lock}>
              قفل کردن
            </button>
            {editing === undefined ? (
              <>
                {!bridge ? (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () =>
                        save(
                          session,
                          session.entries,
                          await connectVault(session.key),
                        ),
                      )
                    }
                  >
                    فعال‌سازی صندوق آوا
                  </button>
                ) : (
                  <>
                    <p>
                      فقط عنوان‌های انتخابی برای آوا قابل مشاهده‌اند و به صورت
                      خوانا روی سرور ذخیره می‌شوند. برای دریافت درخواست‌های
                      تازه، مخزن را دوباره باز کنید.
                    </p>
                    {bridge.pending.map((req) => (
                      <div className={styles.row} key={req.token}>
                        <strong>
                          {
                            {
                              add: "افزودن",
                              view: "مشاهده محلی",
                              delete: "حذف",
                              update: "ویرایش",
                            }[req.action]
                          }{" "}
                          · <bdi>{req.label}</bdi>{" "}
                          {req.approved
                            ? " · تأیید شده، نیازمند بررسی"
                            : req.sealed
                              ? " · رمزگذاری شده"
                              : " · بدون رمز"}
                        </strong>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void run(() => review(session, bridge, req))
                          }
                        >
                          بررسی
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void run(() =>
                              save(session, session.entries, bridge, req.token),
                            )
                          }
                        >
                          رد درخواست
                        </button>
                      </div>
                    ))}
                    <details>
                      <summary>قطع اتصال آوا</summary>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void run(() => save(session, session.entries, null))
                        }
                      >
                        قطع اتصال و پاک کردن درخواست‌های منتظر
                      </button>
                    </details>
                  </>
                )}
                {session.entries.map((entry, i) => (
                  <div className={styles.row} key={i}>
                    <strong dir="auto">{entry.label}</strong>
                    {bridge &&
                      entry.label === entry.label.trim() &&
                      entry.label.length <= 100 &&
                      !/\p{C}/u.test(entry.label) &&
                      session.entries.filter((e) => e.label === entry.label)
                        .length === 1 && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            void run(() =>
                              save(session, session.entries, {
                                ...bridge,
                                labels: bridge.labels.includes(entry.label)
                                  ? bridge.labels.filter(
                                      (l) => l !== entry.label,
                                    )
                                  : [...bridge.labels, entry.label],
                              }),
                            )
                          }
                        >
                          {bridge.labels.includes(entry.label)
                            ? "لغو نمایش عنوان"
                            : "اشتراک عنوان با آوا"}
                        </button>
                      )}
                    <button disabled={busy} onClick={() => edit(i)}>
                      مشاهده و ویرایش
                    </button>
                  </div>
                ))}
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => edit(session.entries.length)}
                >
                  افزودن رمز
                </button>
              </>
            ) : (
              <form
                method="post"
                autoComplete="off"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  if (localOnly) {
                    if (proposal?.request.action === "view")
                      void run(() =>
                        save(
                          session,
                          session.entries,
                          bridge,
                          proposal.request.token,
                        ),
                      );
                    return;
                  }
                  const entries = session.entries.slice();
                  entries[editing] = {
                    label: form.labelField.value,
                    login: form.loginField.value,
                    password: form.secretField.value,
                  };
                  void run(() =>
                    save(session, entries, bridge, proposal?.request.token),
                  );
                }}
              >
                {proposal && (
                  <p>
                    درخواست آوا ·{" "}
                    {
                      {
                        add: "ثبت جدید",
                        view: "نمایش فقط در این صفحه",
                        delete: "برای حذف تأیید جداگانه لازم است",
                        update: "ویرایش",
                      }[proposal.request.action]
                    }{" "}
                    · هیچ رمزی به چت ارسال نمی‌شود.
                  </p>
                )}
                <label>
                  عنوان یا نشانی سرور
                  <input
                    name="labelField"
                    readOnly={!!proposal}
                    required
                    maxLength={160}
                    defaultValue={item?.label}
                  />
                </label>
                <label>
                  نام کاربری
                  <input
                    name="loginField"
                    readOnly={localOnly}
                    dir="ltr"
                    maxLength={320}
                    defaultValue={item?.login}
                  />
                </label>
                <label>
                  رمز عبور
                  <input
                    name="secretField"
                    readOnly={localOnly}
                    dir="ltr"
                    autoComplete="new-password"
                    type={show ? "text" : "password"}
                    required
                    maxLength={2048}
                    defaultValue={item?.password}
                  />
                </label>
                <div className={styles.row}>
                  <button type="button" onClick={() => setShow(!show)}>
                    {show ? "پنهان کردن" : "نمایش رمز"}
                  </button>
                  {proposal?.request.action !== "delete" && (
                    <button className="primary" disabled={busy}>
                      {localOnly ? "اتمام بررسی" : "ذخیره"}
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => edit()}>
                    انصراف
                  </button>
                </div>
                {item &&
                  (!proposal || proposal.request.action === "delete") && (
                    <details>
                      <summary>حذف رمز</summary>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            save(
                              session,
                              session.entries.filter((_, i) => i !== editing),
                              bridge,
                              proposal?.request.token,
                            ),
                          )
                        }
                      >
                        تأیید حذف این رمز از مخزن
                      </button>
                    </details>
                  )}
              </form>
            )}
          </>
        ) : snapshot ? (
          <form
            method="post"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const pass = form.master.value;
              if (!snapshot.box && pass !== form.repeatPass.value) {
                setMessage("تکرار رمز یکسان نیست.");
                return;
              }
              form.reset();
              void run(async () => {
                const opened = await unlock(pass, snapshot);
                if (snapshot.box) {
                  setBridge(snapshot.bridge);
                  setSession(opened);
                  if (snapshot.bridge?.pending.some((req) => req.approved)) {
                    const { next, imported } = await collectApproved(
                      opened.key,
                      snapshot.bridge,
                      opened.entries,
                    );
                    if (imported.length)
                      await save(
                        opened,
                        next,
                        snapshot.bridge,
                        undefined,
                        imported,
                      );
                    else
                      setMessage(
                        "درخواست تأییدشده تکراری یا ناخواناست. لطفاً بررسی کنید.",
                      );
                  }
                } else await save(opened, []);
              });
            }}
          >
            {!snapshot.box && (
              <p>
                یک عبارت طولانی و منحصربه‌فرد انتخاب کنید. اگر رمز اصلی را
                فراموش کنید، بازیابی اطلاعات ممکن نیست.
              </p>
            )}
            <label>
              رمز اصلی (حداقل ۱۶ نویسه)
              <input
                name="master"
                type="password"
                dir="ltr"
                required
                minLength={16}
                autoComplete="off"
              />
            </label>
            {!snapshot.box && (
              <label>
                تکرار رمز اصلی
                <input
                  name="repeatPass"
                  type="password"
                  dir="ltr"
                  required
                  minLength={16}
                  autoComplete="off"
                />
              </label>
            )}
            <button className="primary" disabled={busy}>
              {snapshot.box ? "باز کردن مخزن" : "ساخت مخزن"}
            </button>
          </form>
        ) : null}
        <p role="status">{busy ? "در حال پردازش…" : message}</p>
      </section>
    </main>
  );
}
