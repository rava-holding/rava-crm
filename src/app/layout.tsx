import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "هماهنگ | فضای ساده مدیریت پروژه‌ها",
  description: "پروژه‌ها، مخاطبین، گفتگوها و پیگیری‌ها را در یک فضای کاری ساده مدیریت کنید.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
