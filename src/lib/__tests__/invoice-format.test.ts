import { describe, expect, it } from "vitest";
import {
  formatDisplayText,
  formatJalaliDateSlash,
  formatMoneyEn,
  formatPlainId,
  formatQuantityEn,
  formatValidityMeta,
} from "@/lib/invoice/format";
import { addDaysFromISO } from "@/lib/dates";

describe("invoice format (Latin digits)", () => {
  it("formats large money with en-US grouping", () => {
    expect(formatMoneyEn(4_000_000_000)).toBe("4,000,000,000");
    expect(formatMoneyEn(12_000_000_000)).toBe("12,000,000,000");
    expect(formatMoneyEn(100_000_000_001)).toBe("100,000,000,001");
  });

  it("shows zero amounts", () => {
    expect(formatMoneyEn(0)).toBe("0");
  });

  it("formats jalali slash dates", () => {
    expect(formatJalaliDateSlash("2025-12-15")).toMatch(/^\d{4}\/\d{2}\/\d{2}$/);
    expect(formatJalaliDateSlash("2025-12-15")).not.toMatch(/[۰-۹]/);
  });

  it("computes validity meta with Latin digits", () => {
    const meta = formatValidityMeta("2025-12-15", 15);
    expect(meta).toMatch(/\d{4}\/\d{2}\/\d{2}/);
    expect(meta).toContain("15");
    expect(meta).not.toMatch(/[۰-۹]/);
  });

  it("addDaysFromISO advances Gregorian anchor", () => {
    expect(addDaysFromISO("2025-01-01", 10)).toBe("2025-01-11");
  });

  it("plain ids keep leading zeros and no commas", () => {
    expect(formatPlainId("۰۰۱۲۳۴۵۶۷۸۹")).toBe("00123456789");
    expect(formatPlainId("IR۱۲۳۴")).toBe("IR1234");
  });

  it("display text normalizes Persian and Arabic digits in prose", () => {
    expect(formatDisplayText("مبلغ ۱٬۳۸۰٬۰۰۰٬۰۰۰ ریال (۲۰٪)")).toBe("مبلغ 1٬380٬000٬000 ریال (20٪)");
  });

  it("formats quantity decimals", () => {
    expect(formatQuantityEn(1)).toBe("1");
    expect(formatQuantityEn(2.5)).toBe("2.5");
  });

  it("handles empty plain id", () => {
    expect(formatPlainId("   ")).toBe("");
  });
});