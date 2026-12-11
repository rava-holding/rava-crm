-- Server-revocable sessions, single-use upload capabilities and shared rate limits.
-- Existing stateless cookies are intentionally invalidated by the application (v1 is rejected).
CREATE TABLE IF NOT EXISTS "auth_sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "subject" text DEFAULT '' NOT NULL,
  "expires_at" timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS "auth_sessions_expiry" ON "auth_sessions" ("expires_at");
CREATE INDEX IF NOT EXISTS "auth_sessions_subject" ON "auth_sessions" ("kind", "subject");

CREATE TABLE IF NOT EXISTS "security_nonces" (
  "hash" text PRIMARY KEY NOT NULL,
  "expires_at" timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS "security_nonces_expiry" ON "security_nonces" ("expires_at");

CREATE TABLE IF NOT EXISTS "security_rate_limits" (
  "key" text PRIMARY KEY NOT NULL,
  "hits" integer DEFAULT 1 NOT NULL,
  "reset_at" timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS "security_rate_limits_expiry" ON "security_rate_limits" ("reset_at");
