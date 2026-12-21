// Browser only. Format v1 fixes the KDF parameters; never accept a cost from storage.
export type Entry = { label: string; login: string; password: string };
export type Box = { v: 1; salt: string; iv: string; data: string };
export type Snapshot = { revision: number; box: Box | null };
const utf = new TextEncoder();
const encode = (a: Uint8Array) =>
  btoa(Array.from(a, (b) => String.fromCharCode(b)).join(""));
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const context = (revision: number) =>
  utf.encode("rava:owner:vault:v1:" + revision);

export async function unlock(pass: string, { revision, box }: Snapshot) {
  if (!crypto.subtle || pass.length < 16 || !box !== (revision === 0))
    throw Error();
  const salt = box
    ? decode(box.salt)
    : crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey(
    "raw",
    utf.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  if (box && box.v !== 1) throw Error();
  const entries: Entry[] = box
    ? JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(
            {
              name: "AES-GCM",
              iv: decode(box.iv),
              additionalData: context(revision),
            },
            key,
            decode(box.data),
          ),
        ),
      )
    : [];
  if (
    !Array.isArray(entries) ||
    entries.some(
      (e) =>
        ![e.label, e.login, e.password].every((s) => typeof s === "string"),
    )
  )
    throw Error();
  return { key, salt: encode(salt), entries, revision };
}

export async function seal(
  session: { key: CryptoKey; salt: string; revision: number },
  entries: Entry[],
): Promise<Box> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: context(session.revision + 1) },
    session.key,
    utf.encode(JSON.stringify(entries)),
  );
  return {
    v: 1,
    salt: session.salt,
    iv: encode(iv),
    data: encode(new Uint8Array(encrypted)),
  };
}
