# Security audit — Rava CRM

Scope: application source at base commit `1fd3c0f8982ad70a8f91cfdc18834a8cb61c5ee1`, all App Router APIs, proxy, authentication, uploads/downloads, MCP, client report privacy, PDF rendering and npm dependency tree. This is a source-level audit plus automated regression tests, not a claim of an external penetration test or a production deployment.

## Findings and fixes

| Severity | Finding | Fix and regression coverage |
| --- | --- | --- |
| Critical | Next.js 16.2.6 had critical/high advisories, including proxy bypass and RCE/cache issues. | Upgrade Next.js and eslint-config-next to 16.5.1; update PostCSS and compatible transitive dependencies. Override only the vulnerable esbuild used by Drizzle tooling to 0.25.12. `npm audit`: 0 vulnerabilities. |
| High | Admin APIs relied only on proxy matching. A route invoked directly, or a future matcher mistake, could expose CRM, reports, files, invoices and MCP settings. | Independent `requireAdmin` checks in every admin route; client/admin session separation is enforced in route handlers. `security.test.ts`: route-level authorization. |
| High | Sessions were stateless and replayable after logout/password reset. | Random v2 sessions are stored as opaque IDs in Postgres, checked on every request, revoked on logout and on password reset. Legacy v1 cookies are rejected. Client access removal revokes sessions when no company access remains. |
| High | Redirects trusted Host/X-Forwarded-Host, allowing open redirects and poisoned login/reset links. | Internal redirects now use relative `Location` values. HTTPS upgrade uses only configured canonical APP_URL. Tests include hostile forwarded hosts. |
| High | Upload tokens were reusable and could be replayed concurrently. | New signed tokens include a random nonce; Postgres unique nonce consumption makes them single-use and race-safe. Invalid/malformed files do not consume a link. |
| High | Cookie-authenticated mutations had no explicit CSRF/origin checks. | Same-origin/Fetch Metadata checks on admin/client mutations and public forms. CLI/MCP requests without Origin remain supported. |
| High | File downloads served user-controlled HTML/SVG/XML/JS MIME types on the app origin. | Active content is forced to `application/octet-stream`; attachment disposition, filename sanitization, `nosniff`, sandbox CSP and `no-store` are applied. New uploads require a valid base64 data URL. |
| Medium | Login throttles were process-local and trusted spoofable forwarded IP headers. | Shared atomic Postgres rate limits; forwarded IPs are only trusted with explicit `TRUST_PROXY=1`. Admin/client token quotas are serialized with transaction locks. |
| Medium | Admin reset token consumption and password persistence were separate operations. | Token consumption, password hash update, invalidation of other links and revocation of sessions commit atomically. Password reset minimum is 12 characters. |
| Medium | Email scanners could consume client login tokens on GET. | GET only redirects to a confirmation page; explicit POST consumes the token. Replay is rejected. |
| Medium | Unshared tasks could retain visible report comments. | Client report comments are filtered against currently shared business tasks and active time entries; owner/admin views remain unchanged. |
| Medium | Unbounded JSON/form parsing and malformed MCP confirmation signatures could cause resource/error issues. | Bounded streaming body reader, explicit content types, bounded token formats and strict Bearer parsing. |
| Medium | User-entered links could contain executable schemes. | HTTP(S)-only external URL validation on server and UI; email/phone link validators reject header injection and unsafe input. |
| Medium | PDF Chrome always disabled sandbox and could perform network requests. | Sandbox is enabled by default; an explicit `CHROME_NO_SANDBOX=1` is required only for constrained local environments. JavaScript is disabled and network requests are aborted during rendering. |
| Low | Missing browser security headers and private-response caching. | CSP, frame-ancestors, HSTS, nosniff, referrer and permissions policies. Pages use `strict-origin-when-cross-origin` so browser forms preserve Origin; sensitive token/file/MCP responses use `no-referrer`. Sensitive API responses use no-store. Same-origin invoice PDF iframe remains supported. |

## Test evidence

- `TEST_DATABASE_URL=postgresql://.../rava_crm_test npm test`: **87 tests passed** across 10 files (21 new security tests plus existing business/privacy tests).
- `src/lib/__tests__/security.test.ts` tests direct route access without proxy, session replay/logout/reset revocation, legacy token rejection, CSRF, hostile forwarded hosts, streamed body limits, concurrent quotas, client token consumption, upload replay races, active-content downloads, MCP token parsing, confirmation-token validation, unsafe URLs and unshared-task comments.
- Existing client-report privacy tests cover all 5 report periods and verify that execution-team identities remain hidden in client outputs and preserved in internal reports.
- `npm audit`: **0 vulnerabilities** (production and development dependencies).
- Type generation, TypeScript, production build and platform health check are run as the final validation sequence.

## Deployment requirements

1. Back up PostgreSQL and run `drizzle/0019_security_hardening.sql` before starting the new version. The repository's `deploy/migrate.sh` applies SQL files automatically.
2. Set `SESSION_SECRET` to a cryptographically random value of at least 32 characters (e.g. `openssl rand -hex 32`). The previous 16-character minimum is no longer accepted.
3. Set `APP_URL` to the canonical public HTTPS origin, without a path/query. Keep `MCP_TOKEN` random and at least 24 characters; 32+ bytes is recommended.
4. Set `TRUST_PROXY=1` only behind a trusted edge that overwrites `CF-Connecting-IP`/`X-Forwarded-For`. Otherwise leave it unset/0; requests share a conservative global fallback bucket.
5. Existing admin/client sessions are intentionally invalidated. Users must log in again. Client email links now require one explicit confirmation click.
6. Upload links are single-use. MCP clients must request a fresh link after a successful upload; the tool description and response note are updated.
7. Do not set `CHROME_NO_SANDBOX=1` on production. Use a non-root service account and a working Chrome sandbox.
8. Redact token query parameters in reverse-proxy/access logs and rotate `MCP_TOKEN` if it has previously been logged or shared. No real SMTP email is sent by the automated tests.

## Out of scope / operational follow-up

- No access to production servers, live SMTP, or real customer data was used. No deployment or email was sent.
- The patch cannot rotate existing secrets or inspect Cloudflare/nginx logs. Those are owner-operated steps.
- The app is intentionally single-owner; MCP bearer/URL tokens grant owner-level access. Keep them private and rotate on suspected exposure.
- The existing email/report approval workflow remains unchanged; client reports still use the project's privacy sanitizers.
