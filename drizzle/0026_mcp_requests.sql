CREATE TABLE IF NOT EXISTS "mcp_requests" (
	"user_id" integer NOT NULL,
	"tool" text NOT NULL,
	"key" text NOT NULL,
	"digest" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_requests_user_id_tool_key_pk" PRIMARY KEY("user_id","tool","key")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_requests_created_idx" ON "mcp_requests" USING btree ("created_at");