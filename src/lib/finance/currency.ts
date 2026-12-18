export type Unit = "تومان" | "ریال";

export function displayAmount(rial: string, unit: Unit) {
  const raw = BigInt(rial);
  const n = raw < 0 ? -raw : raw;
  const scale = BigInt(unit === "تومان" ? 10 : 1);
  const fraction = n % scale;
  return (
    (raw < 0 ? "−" : "") +
    (n / scale).toLocaleString("fa-IR") +
    (fraction ? "٫" + fraction.toLocaleString("fa-IR") : "")
  );
}

export function asRial(value: string, unit: Unit) {
  const s = value
    .trim()
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace("٫", ".");
  if (
    !/^(?:[0-9]+|[0-9]{1,3}(?:[,٬ ][0-9]{3})+)(?:\.[0-9])?$/.test(s) ||
    (unit === "ریال" && s.includes("."))
  )
    return null;
  const [whole, part = "0"] = s.replace(/[,٬ ]/g, "").split(".");
  return String(
    unit === "تومان"
      ? BigInt(whole) * BigInt(10) + BigInt(part)
      : BigInt(whole),
  );
}
