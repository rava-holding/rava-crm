import { describe, expect, it } from "vitest";
import { groupValues, isSectionTag, normalizeLetters, normalizeSearch, parseSectionBy, parseTag } from "@/lib/tags";

describe("parseTag", () => {
  it("plain tag", () => expect(parseTag("جریان")).toEqual({ group: null, value: "جریان" }));
  it("grouped tag, trims both sides", () => expect(parseTag("  نوع :  جلسه ")).toEqual({ group: "نوع", value: "جلسه" }));
  it("full-width colon", () => expect(parseTag("نوع：توسعه")).toEqual({ group: "نوع", value: "توسعه" }));
  it("splits at the first colon only", () => expect(parseTag("نوع: a:b")).toEqual({ group: "نوع", value: "a:b" }));
  it("empty side is a plain tag", () => {
    expect(parseTag("نوع:").group).toBeNull();
    expect(parseTag(":جلسه").group).toBeNull();
    expect(parseTag(":").value).toBe("");
  });
  it("normalises Arabic letters", () => expect(parseTag("نوع: كاري يك")).toEqual({ group: "نوع", value: "کاری یک" }));
});

describe("normalisation", () => {
  it("letters", () => expect(normalizeLetters("  ي  ك ")).toBe("ی ک"));
  it("search digits and case", () => expect(normalizeSearch("ABC ۱۲٣")).toBe("abc 123"));
});

describe("parseSectionBy", () => {
  it("empty", () => expect(parseSectionBy("  ")).toBeNull());
  it("group", () => expect(parseSectionBy("نوع")).toEqual({ kind: "group", key: "نوع" }));
  it("project", () => { expect(parseSectionBy("project")?.kind).toBe("project"); expect(parseSectionBy("پروژه")?.kind).toBe("project"); });
  it("plain tag", () => expect(parseSectionBy("tag:جریان")).toEqual({ kind: "tag", key: "جریان" }));
  it("bare tag: prefix is nothing", () => expect(parseSectionBy("tag:")).toBeNull());
});

describe("helpers", () => {
  it("groupValues sorted and deduped", () => expect(groupValues(["نوع: ب", "نوع: الف", "نوع: ب", "درخواست: x", "جریان"], "نوع")).toEqual(["الف", "ب"]));
  it("isSectionTag", () => {
    expect(isSectionTag("نوع: جلسه", { kind: "group", key: "نوع" })).toBe(true);
    expect(isSectionTag("درخواست: س", { kind: "group", key: "نوع" })).toBe(false);
    expect(isSectionTag("جریان", { kind: "tag", key: "جریان" })).toBe(true);
    expect(isSectionTag("جریان", null)).toBe(false);
  });
});
