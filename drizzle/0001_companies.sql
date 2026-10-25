CREATE TABLE "companies" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"industry" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"website" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "companies_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "company_id" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_id" integer;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Data: turn existing free-text client/company names into company rows and link them.
INSERT INTO "companies" ("name")
SELECT DISTINCT btrim(n) FROM (
  SELECT "client" AS n FROM "projects"
  UNION SELECT "company" FROM "contacts"
) names
WHERE btrim(n) <> '' AND btrim(n) <> 'بدون کارفرما'
ON CONFLICT ("name") DO NOTHING;--> statement-breakpoint
UPDATE "projects" p SET "company_id" = c."id" FROM "companies" c WHERE c."name" = btrim(p."client");--> statement-breakpoint
UPDATE "contacts" t SET "company_id" = c."id" FROM "companies" c WHERE c."name" = btrim(t."company");
