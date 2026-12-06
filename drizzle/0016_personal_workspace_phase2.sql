CREATE TABLE IF NOT EXISTS "followup_recurrence" (
  "id" serial PRIMARY KEY NOT NULL,
  "template_followup_id" integer NOT NULL REFERENCES "followups"("id") ON DELETE cascade,
  "freq" text NOT NULL,
  "interval" integer DEFAULT 1 NOT NULL,
  "by_weekday" integer[] DEFAULT '{}'::integer[] NOT NULL,
  "by_jalali_day" integer DEFAULT 0 NOT NULL,
  "until" text DEFAULT '' NOT NULL,
  "last_expanded_on" text DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "followup_recurrence_template" ON "followup_recurrence" ("template_followup_id");
ALTER TABLE "followups" ADD COLUMN IF NOT EXISTS "personal_amount_rial" bigint;
ALTER TABLE "followups" ADD COLUMN IF NOT EXISTS "personal_finance_note" text DEFAULT '' NOT NULL;
ALTER TABLE "followups" ADD COLUMN IF NOT EXISTS "recurrence_rule_id" integer REFERENCES "followup_recurrence"("id") ON DELETE set null;
ALTER TABLE "followups" ADD CONSTRAINT "followups_personal_finance_only" CHECK (
  "workspace_type" = 'PERSONAL' OR ("personal_amount_rial" IS NULL AND "personal_finance_note" = '')
);