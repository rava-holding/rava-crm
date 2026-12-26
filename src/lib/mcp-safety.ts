import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { signConfirm, verifyConfirm, confirmError } from "./confirm";
import { CrmError } from "./crm";

/** Create tools that accept an optional requestKey. */
export const IDEMPOTENT_TOOLS = new Set([
  "log_time", "record_payment", "create_invoice", "create_invoice_from_milestone",
  "record_received_item", "create_project", "create_followup", "log_activity",
]);
/** Tools whose data layer rejects everyone but the owner; other accounts do not see them at all. */
export const OWNER_TOOLS = new Set([
  "vault_directory", "vault_request", "vault_status", "post_benefit", "reverse_benefit",
  "list_daily_activity", "log_daily_activity", "resolve_team_review", "finance_post",
]);

export const requestKeyArg = z.string().trim().min(8).max(100).optional()
  .describe("Unique id for this one intended record (e.g. a UUID). Reuse the same value when retrying: the record is created only once.");

export const currentRequest = new AsyncLocalStorage<{ tool: string; key: string; args: Record<string, unknown> }>();

/** A page of a list: the items stay a plain array and the paging note is sent as a second text block. */
export class Page {
  constructor(public items: unknown[], public note: string | null) {}
}
export const pageArgs = {
  limit: z.number().int().min(1).max(200).optional().describe("Max rows (default 50)"),
  offset: z.number().int().min(0).optional().describe("Rows to skip, for the next page"),
};
export function slicePage<T>(rows: T[], { limit = 50, offset = 0 }: { limit?: number; offset?: number }) {
  const items = rows.slice(offset, offset + limit);
  const next = offset + items.length;
  const note = next < rows.length ? `Showing ${offset + 1}-${next} of ${rows.length}. Call again with offset=${next} for more.` : null;
  return { items, note };
}
/** Drops null and empty-string fields from list rows; an absent field means empty. */
export const lean = <T extends object>(row: T) =>
  Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== "")) as Partial<T>;
export const page = <T extends object>(rows: T[], args: { limit?: number; offset?: number }) => {
  const { items, note } = slicePage(rows, args);
  return new Page(items.map(lean), note);
};

export const PREVIEW_CHARS = 200;
export const shortContent = <T extends { content: string }>(a: T) =>
  a.content.length > PREVIEW_CHARS ? { ...a, content: a.content.slice(0, PREVIEW_CHARS), contentTruncated: true } : a;

/**
 * Two-step confirmation for actions that leave the CRM or lock a record. The token is bound to the arguments
 * and to the summary, so it stops working when the recipients or the content change.
 */
export async function confirmed(tool: string, args: Record<string, unknown>, summary: unknown, execute: () => Promise<unknown>) {
  const bound = { ...args, summary };
  const token = args.confirm_token as string | undefined;
  if (!token) return {
    status: "confirmation_required", willDo: summary, confirm_token: signConfirm(tool, bound),
    instruction: "هنوز کاری انجام نشده. این خلاصه را به کاربر نشان دهید؛ فقط با تأیید صریح او، همین ابزار را با همان ورودی‌ها و confirm_token دوباره صدا بزنید.",
  };
  // argsDigest ignores confirm_token, so `bound` hashes the same on both calls.
  const verdict = await verifyConfirm(tool, bound, token);
  if (verdict !== "ok") throw new CrmError(confirmError(verdict));
  return execute();
}
export const confirmArg = z.string().optional().describe("Token from the first call; pass it only after the user explicitly confirmed");
