import { expect, it } from "vitest";
import { z } from "zod";
import { requestSchema } from "../vault-bridge";

it("publishes portable MCP input constraints while retaining runtime checks", () => {
  const schema = z.toJSONSchema(requestSchema, {
    target: "draft-7",
    io: "input",
  });
  for (const field of Object.values(schema.properties ?? {})) {
    for (const key of ["format", "contentEncoding", "pattern"])
      expect(field).not.toHaveProperty(key);
  }
  const valid = {
    token: crypto.randomUUID(),
    action: "add",
    label: " سرور آوا ",
    sealed: "A".repeat(512),
  };
  expect(requestSchema.parse(valid).label).toBe("سرور آوا");
  for (const invalid of [
    { label: "a\u200eb" },
    { label: " " },
    { label: "a".repeat(101) },
    { token: "invalid" },
    { sealed: "!".repeat(512) },
    { sealed: "AAAA" },
    { password: "invalid" },
    { action: "unknown" },
  ]) {
    expect(requestSchema.safeParse({ ...valid, ...invalid }).success).toBe(
      false,
    );
  }
});
