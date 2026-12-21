import { z } from "zod";

export const requestSchema = z.strictObject({
  token: z.uuid(),
  action: z.enum(["add", "view", "update", "delete"]),
  label: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\p{C}]+$/u),
  sealed: z.base64().length(512).optional(),
});
export type VaultRequest = z.infer<typeof requestSchema>;
export const configSchema = z.strictObject({
  publicKey: z.base64().max(800),
  wrapped: z.base64().max(5000),
  labels: z.array(requestSchema.shape.label).max(100),
});
export type Bridge = z.infer<typeof configSchema> & {
  token: string;
  pending: VaultRequest[];
};
