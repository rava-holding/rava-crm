import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { BRAND } from "@/lib/brand";
import { themeScript } from "@/lib/theme";
import { ThemeSync } from "@/components/ThemeSync";
import "./globals.css";

const vazirmatn = localFont({
  src: "../fonts/Vazirmatn-Variable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-vazirmatn",
});

export const metadata: Metadata = {
  title: `${BRAND.name} | ${BRAND.tagline}`,
  description: BRAND.description,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f7f7" }, { media: "(prefers-color-scheme: dark)", color: "#191a1d" }],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="fa" dir="rtl" className={vazirmatn.variable} suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
    <body><ThemeSync />{children}</body>
  </html>;
}
