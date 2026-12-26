// Browser only. Format v1 fixes the KDF parameters; never accept a cost from storage.
export type Entry = { label: string; login: string; password: string };
export type Box = { v: 1; salt: string; iv: string; data: string };
export type Snapshot = { revision: number; box: Box | null; bridge?: Bridge };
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

import type { Bridge, VaultRequest } from "./vault-bridge";
const rsa = { name: "RSA-OAEP", hash: "SHA-256" };
export async function connectVault(key: CryptoKey): Promise<Bridge> {
  const pair = await crypto.subtle.generateKey(
    { ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ["encrypt", "decrypt"],
  );
  const publicKey = encode(
    new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)),
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf.encode("ava-key:" + publicKey) },
    key,
    await crypto.subtle.exportKey("pkcs8", pair.privateKey),
  );
  return {
    publicKey,
    wrapped: encode(new Uint8Array([...iv, ...new Uint8Array(wrapped)])),
    labels: [],
    pending: [],
    token: crypto.randomUUID(),
  };
}

export async function openSubmission(
  key: CryptoKey,
  bridge: Bridge,
  req: VaultRequest,
): Promise<Entry> {
  if (!req.sealed || !["add", "update"].includes(req.action)) throw Error();
  const bytes = decode(bridge.wrapped);
  const secret = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.slice(0, 12),
      additionalData: utf.encode("ava-key:" + bridge.publicKey),
    },
    key,
    bytes.slice(12),
  );
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    secret,
    rsa,
    false,
    ["decrypt"],
  );
  const clear = await crypto.subtle.decrypt(
    {
      name: rsa.name,
      label: utf.encode(JSON.stringify([req.token, req.action, req.label])),
    },
    privateKey,
    decode(req.sealed),
  );
  const { login, password } = JSON.parse(new TextDecoder().decode(clear));
  if (typeof login !== "string" || typeof password !== "string" || !password)
    throw Error();
  return { label: req.label, login, password };
}

// Only decrypt after a successful local unlock. Never replace existing records.
export async function collectApproved(
  key: CryptoKey,
  bridge: Bridge,
  entries: Entry[],
) {
  const next = [...entries],
    imported: string[] = [];
  const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();
  const seen = new Set(entries.map((e) => normalize(e.label)));
  for (const req of bridge.pending) {
    if (
      req.approved !== true ||
      req.action !== "add" ||
      !req.sealed ||
      seen.has(normalize(req.label))
    )
      continue;
    try {
      const entry = await openSubmission(key, bridge, req);
      next.push(entry);
      imported.push(req.token);
      seen.add(normalize(entry.label));
    } catch {
      // Invalid ciphertext must not block access to other records.
    }
  }
  return { next, imported };
}
