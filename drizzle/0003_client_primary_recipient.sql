ALTER TABLE "client_users" ADD COLUMN "is_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Data: the earliest client user of each company becomes its main recipient.
UPDATE "client_users" SET "is_primary" = true WHERE "id" IN (SELECT min("id") FROM "client_users" GROUP BY "company_id");
