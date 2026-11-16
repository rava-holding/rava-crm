import { describe, expect, it } from "vitest";
import { buildSections, buildTagGroups, groupByTag, groupByTagAll } from "@/lib/portal";

type E = Parameters<typeof buildSections>[0][number];
let id = 0;
const e = (minutes: number, tags: string[], projectName = "پ۱"): E => ({ id: ++id, minutes, tags, projectName, person: "الف", description: "", workDate: "2026-11-01" } as unknown as E);
const sample = [
  e(60, ["نوع: جلسه", "درخواست: سهیل"]), e(120, ["نوع: توسعه", "جریان"]), e(30, ["نوع: توسعه", "نوع: جلسه"]),
  e(90, ["جریان"]), e(30, []), e(30, ["درخواست: سارا"]),
];
const total = sample.reduce((a, x) => a + x.minutes, 0);

describe("buildSections", () => {
  it("sum of sections equals the total (multi-value, untagged rows included)", () => {
    const s = buildSections(sample, { kind: "group", key: "نوع" });
    expect(s.reduce((a, x) => a + x.minutes, 0)).toBe(total);
    expect(s.reduce((a, x) => a + x.entries.length, 0)).toBe(sample.length);
  });
  it("first value alphabetically decides; «سایر» is last", () => {
    const s = buildSections(sample, { kind: "group", key: "نوع" });
    expect(s.map(x => [x.name, x.minutes])).toEqual([["توسعه", 150], ["جلسه", 60], ["سایر", 150]]);
    expect(s.at(-1)?.isOther).toBe(true);
  });
  it("plain tag and project sections also add up", () => {
    expect(buildSections(sample, { kind: "tag", key: "جریان" }).reduce((a, x) => a + x.minutes, 0)).toBe(total);
    const p = buildSections([e(10, [], "الف"), e(20, [], "ب")], { kind: "project", key: "project" });
    expect(p.map(x => x.name)).toEqual(["ب", "الف"]);
  });
  it("no «سایر» when everything has a value", () => {
    expect(buildSections([e(30, ["نوع: الف"])], { kind: "group", key: "نوع" }).some(x => x.isOther)).toBe(false);
  });
});

describe("buildTagGroups", () => {
  const g = buildTagGroups(sample);
  it("one table per group, overlap and missing counted", () => {
    const type = g.find(x => x.group === "نوع")!;
    expect(type.hasOverlap).toBe(true);
    expect(type.missingMinutes).toBe(150);
    expect(type.rows).toEqual([{ name: "توسعه", minutes: 150 }, { name: "جلسه", minutes: 90 }]);
    expect(g.find(x => x.group === "درخواست")!.hasOverlap).toBe(false);
  });
  it("none when no grouped tags", () => expect(buildTagGroups([e(30, ["جریان"])])).toEqual([]));
});

describe("byTag", () => {
  it("plain only, byTagAll keeps raw tags", () => {
    expect(groupByTag(sample).map(x => x.name).sort()).toEqual(["بدون برچسب", "جریان"].sort());
    expect(groupByTagAll(sample).some(x => x.name === "نوع: جلسه")).toBe(true);
  });
});
