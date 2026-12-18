import { expect, it } from "vitest";
import { asRial, displayAmount } from "../finance/currency";

it("keeps every rial when switching units", () => {
  for (const r of ["0", "1", "14", "102030405", "999999999999999999"]) {
    for (const u of ["تومان", "ریال"] as const)
      expect(asRial(displayAmount(r, u), u)).toBe(r);
  }
  expect(asRial("۱۲٬۳۴۵٫۶", "تومان")).toBe("123456");
  expect(asRial("١٢٣,٤٥٦", "ریال")).toBe("123456");
  expect(displayAmount("-1", "تومان")).toBe("−۰٫۱");
});
it("rejects fractional rials and invalid grouping", () => {
  for (const x of ["2.0", "۱٫۱", "1,5", "-1", "1e4", ""])
    expect(asRial(x, "ریال")).toBeNull();
  expect(asRial("1.11", "تومان")).toBeNull();
});
