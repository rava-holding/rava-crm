ALTER TABLE "followups" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "followups" ADD COLUMN "company_id" integer;--> statement-breakpoint
ALTER TABLE "followups" ADD COLUMN "parent_id" integer;--> statement-breakpoint
ALTER TABLE "followups" ADD COLUMN "status" text DEFAULT 'باز' NOT NULL;--> statement-breakpoint
ALTER TABLE "followups" ADD COLUMN "snoozed_until" timestamp;--> statement-breakpoint
ALTER TABLE "followups" ADD CONSTRAINT "followups_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "followups" ADD CONSTRAINT "followups_parent_id_followups_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."followups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
UPDATE "followups" SET "status" = 'انجام‌شده' WHERE "is_done" = true;
