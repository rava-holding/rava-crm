CREATE TABLE IF NOT EXISTS "owner_vault" (
	"id" integer PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"envelope" text NOT NULL,
	CONSTRAINT "owner_vault_singleton" CHECK ("owner_vault"."id" = 1 AND "owner_vault"."revision" > 0)
);
