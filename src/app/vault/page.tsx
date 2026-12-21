"use client";
import { useEffect, useState, useCallback } from "react";
import { seal, unlock, type Entry, type Snapshot } from "@/lib/vault-crypto";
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
    setMessage("");
  }
  async function save(current: Session, entries: Entry[]) {
    const box = await seal(current, entries);
    const revision = current.revision;
    const r = await fetch("/api/vault", {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ revision, box }),
    });
    if (!r.ok) {
      setMessage(
        r.status === 409
          ? "نسخه تغییر کرده است. صفحه را دوباره باز کنید."
          : "ذخیره انجام نشد. اتصال و حجم مخزن را بررسی کنید.",
      );
      return;
    }
    setSession({ ...current, entries, revision: revision + 1 });
    edit();
    setMessage("ذخیره شد.");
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
  const item = editing === undefined ? undefined : session?.entries[editing];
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
                {session.entries.map((entry, i) => (
                  <div className={styles.row} key={i}>
                    <strong dir="auto">{entry.label}</strong>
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
                  const entries = session.entries.slice();
                  entries[editing] = {
                    label: form.labelField.value,
                    login: form.loginField.value,
                    password: form.secretField.value,
                  };
                  void run(() => save(session, entries));
                }}
              >
                <label>
                  عنوان یا نشانی سرور
                  <input
                    name="labelField"
                    required
                    maxLength={160}
                    defaultValue={item?.label}
                  />
                </label>
                <label>
                  نام کاربری
                  <input
                    name="loginField"
                    dir="ltr"
                    maxLength={320}
                    defaultValue={item?.login}
                  />
                </label>
                <label>
                  رمز عبور
                  <input
                    name="secretField"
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
                  <button className="primary" disabled={busy}>
                    ذخیره
                  </button>
                  <button type="button" disabled={busy} onClick={() => edit()}>
                    انصراف
                  </button>
                </div>
                {item && (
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
                if (snapshot.box) setSession(opened);
                else await save(opened, []);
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
