import { Forbidden } from "@/db";
import { expect, it, vi } from "vitest";
import { seal, unlock } from "../vault-crypto";
import { readVault, writeVault, vaultStatus } from "../owner-vault";

const identity = vi.hoisted(() => ({ id: 1, source: "web" }));
vi.mock("@/db", () => ({
  actor: () => identity,
  Forbidden: class extends Error {},
  db: {},
}));

it("encrypts the whole record, randomizes writes and authenticates revision and content", async () => {
  const pass = "only for a synthetic test";
  const first = await unlock(pass, { box: null, revision: 0 });
  const entries = [
    {
      label: "private server",
      login: "synthetic",
      password: "secret only in browser",
    },
  ];
  const box = await seal(first, entries);
  expect(box.iv).not.toEqual((await seal(first, entries)).iv);
  for (const value of Object.values(entries[0]))
    expect(JSON.stringify(box)).not.toContain(value);
  const snapshot = { box, revision: 1 };
  expect((await unlock(pass, snapshot)).entries).toEqual(entries);
  await expect(unlock(pass + "!", snapshot)).rejects.toThrow();
  await expect(unlock(pass, { box, revision: 2 })).rejects.toThrow();
  const data = (box.data.startsWith("A") ? "B" : "A") + box.data.slice(1);
  await expect(
    unlock(pass, { box: { ...box, data }, revision: 1 }),
  ).rejects.toThrow();
});
it("denies other staff, upload links and MCP before any envelope query", async () => {
  try {
    for (const user of [
      { id: 2, source: "web" },
      { id: 1, source: "upload" },
      { id: 1, source: "mcp" },
    ]) {
      Object.assign(identity, user);
      await expect(readVault()).rejects.toThrow(Forbidden);
      await expect(writeVault({})).rejects.toThrow(Forbidden);
      if (user.source !== "mcp")
        await expect(vaultStatus()).rejects.toThrow(Forbidden);
    }
  } finally {
    Object.assign(identity, { id: 1, source: "web" });
  }
  expect(await writeVault({ revision: 0, password: "plaintext" })).toBe(400);
});
