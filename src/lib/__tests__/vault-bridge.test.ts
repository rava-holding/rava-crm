import { it, expect } from "vitest";
import { publicEncrypt, createPublicKey } from "node:crypto";
import {
  unlock,
  collectApproved,
  connectVault,
  openSubmission,
} from "../vault-crypto";
import { requestSchema } from "../vault-bridge";

it("opens only bound ciphertext with the correct vault key", async () => {
  const { key } = await unlock("synthetic passphrase", {
    box: null,
    revision: 0,
  });
  const bridge = await connectVault(key);
  const action = "add" as const,
    label = "sample",
    token = bridge.token;
  const input = { login: "test", password: "synthetic" };
  const sealed = publicEncrypt(
    {
      key: createPublicKey({
        format: "der",
        type: "spki",
        key: Buffer.from(bridge.publicKey, "base64"),
      }),
      oaepHash: "sha256",
      oaepLabel: Buffer.from(JSON.stringify([token, action, label])),
    },
    Buffer.from(JSON.stringify(input)),
  ).toString("base64");
  const request = requestSchema.parse({ token, label, action, sealed });
  expect(requestSchema.safeParse({ ...request, approved: true }).success).toBe(
    false,
  );
  bridge.pending = [request];
  expect((await collectApproved(key, bridge, [])).imported).toEqual([]);
  bridge.pending = [
    { ...request, approved: true, label: "mismatched" },
    { ...request, approved: true, action: "update" },
    { ...request, approved: true },
  ];
  const imported = await collectApproved(key, bridge, []);
  expect(imported).toEqual({ next: [{ label, ...input }], imported: [token] });
  const existing = [{ label: "SAMPLE", login: "prior", password: "original" }];
  expect(await collectApproved(key, bridge, existing)).toEqual({
    next: existing,
    imported: [],
  });
  expect(await openSubmission(key, bridge, request)).toEqual({
    label,
    ...input,
  });
  await expect(
    openSubmission(key, bridge, { ...request, label: "other" }),
  ).rejects.toThrow();
  expect(
    requestSchema.safeParse({ ...request, password: "plaintext" }).success,
  ).toBe(false);
}, 15000);
