import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(process.cwd(), "brand/rava/fonts");
const FILES: { name: string; weight: number }[] = [
  { name: "Vazirmatn-Regular.woff2", weight: 400 },
  { name: "Vazirmatn-Medium.woff2", weight: 500 },
  { name: "Vazirmatn-Bold.woff2", weight: 700 },
  { name: "Vazirmatn-ExtraBold.woff2", weight: 800 },
];

/** Self-hosted Vazirmatn @font-face rules (data URLs) for Puppeteer PDF. */
export function invoiceFontFaces() {
  return FILES.map(({ name, weight }) => {
    try {
      const b64 = readFileSync(join(DIR, name)).toString("base64");
      return `@font-face{font-family:"Vazirmatn";src:url(data:font/woff2;base64,${b64}) format("woff2");font-weight:${weight};font-style:normal;}`;
    } catch {
      return "";
    }
  }).join("\n");
}