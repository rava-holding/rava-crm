import { z } from "zod";

// Keep client discovery portable. Runtime refinements retain the full checks
// without emitting Unicode property escapes or nonstandard base64 metadata.
const uuid = z.uuid();
const base64 = z.base64();
export const requestSchema = z.strictObject({
  token: z.string().refine((value) => uuid.safeParse(value).success),
  action: z.enum(["add", "view", "update", "delete"]),
  label: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !/\p{C}/u.test(value)),
  sealed: z
    .string()
    .length(512)
    .refine((value) => base64.safeParse(value).success)
    .optional(),
});
export type VaultRequest = z.infer<typeof requestSchema>;
export const configSchema = z.strictObject({
  publicKey: z.base64().max(800),
  wrapped: z.base64().max(5000),
  labels: z.array(requestSchema.shape.label).max(100),
});
export type Bridge = z.infer<typeof configSchema> & {
  token: string;
  pending: (VaultRequest & { approved?: true })[];
};
