CREATE TABLE IF NOT EXISTS "note_categories" (
  "id" serial PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "note_categories_name" ON "note_categories" ("name");
INSERT INTO "note_categories" ("name")
SELECT unnest(ARRAY[
  'خلاصه جلسات',
  'تصمیم‌ها',
  'ایده و طرح',
  'مرجع و دانش',
  'پیگیری داخلی',
  'یادآوری',
  'متفرقه'
]::text[])
ON CONFLICT ("name") DO NOTHING;

CREATE TABLE IF NOT EXISTS "workspace_notes" (
  "id" serial PRIMARY KEY NOT NULL,
  "title" text NOT NULL,
  "body" text DEFAULT '' NOT NULL,
  "category" text DEFAULT '' NOT NULL,
  "workspace_type" text DEFAULT 'BUSINESS' NOT NULL,
  "project_id" integer REFERENCES "projects"("id") ON DELETE SET NULL,
  "company_id" integer REFERENCES "companies"("id") ON DELETE SET NULL,
  "pinned" boolean DEFAULT false NOT NULL,
  "author_source" text DEFAULT 'owner' NOT NULL,
  "deleted_at" timestamp,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "workspace_notes_workspace_active" ON "workspace_notes" ("workspace_type") WHERE "deleted_at" IS NULL;