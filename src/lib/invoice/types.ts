import type { InvoiceParty } from "@/db/schema";
import type { getInvoice } from "@/lib/accounting";

export type InvoiceView = Awaited<ReturnType<typeof getInvoice>>;
export type PartyView = InvoiceParty;