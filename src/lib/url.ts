/** Validate user-provided external links without importing any Node-only modules. */
export function safeExternalUrl(value: string, allowBare = false) {
  const raw = value.trim();
  if (!raw || /[\u0000-\u0020\\]/.test(raw) || raw.startsWith("//")) return null;
  const candidate = /^https?:\/\//i.test(raw) ? raw : allowBare && /^[^/:?#]+\.[^/:?#]+(?::\d+)?(?:[/?#].*)?$/.test(raw) ? `https://${raw}` : "";
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function safeEmailLink(value: string) {
  const email = value.trim();
  return !/[?&#,;]/.test(email) && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email) ? `mailto:${email}` : null;
}

export function safePhoneLink(value: string) {
  return /^\+?[\d\s().-]{3,30}$/.test(value.trim()) ? `tel:${value.trim().replace(/[^+\d]/g, "")}` : null;
}
