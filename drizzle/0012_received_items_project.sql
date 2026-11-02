ALTER TABLE "received_items" ADD COLUMN "project_id" integer;--> statement-breakpoint
ALTER TABLE "received_items" ADD CONSTRAINT "received_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Items recorded before this column existed: link them to the company's project when it has exactly one.
UPDATE "received_items" SET "project_id" = (SELECT "id" FROM "projects" WHERE "company_id" = "received_items"."company_id" LIMIT 1) WHERE "project_id" IS NULL AND (SELECT count(*) FROM "projects" p WHERE p."company_id" = "received_items"."company_id") = 1;
