CREATE TABLE IF NOT EXISTS "personal_categories" (
  "id" serial PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "personal_categories_name" ON "personal_categories" ("name");
INSERT INTO "personal_categories" ("name")
SELECT unnest(ARRAY['خانواده', 'سلامت', 'مالی شخصی', 'خانه', 'یادگیری', 'سفر', 'متفرقه']::text[])
ON CONFLICT ("name") DO NOTHING;