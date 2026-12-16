export function stampSection(status: string) {
  const stamp = status === "پیش‌نویس" ? "پیش‌نویس" : status === "باطل" ? "باطل" : "";
  return stamp ? `<div class="stamp">${stamp}</div>` : "";
}

export function signatureSection() {
  return `<div class="sign"><div>امضای فروشنده</div><div>مهر و امضای خریدار</div></div>`;
}