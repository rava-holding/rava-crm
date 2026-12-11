# fix(security): harden authentication, uploads and API boundaries

Base: `main` at `1fd3c0f8982ad70a8f91cfdc18834a8cb61c5ee1`

Branch: `security/hardening`

Scope: security fixes and regression tests; no unrelated UI redesign, production deployment or real email sending.

## خلاصهٔ فارسی

این PR کنترل‌های امنیتی را در لایهٔ route و دیتابیس تقویت می‌کند، وابستگی‌های آسیب‌پذیر را به‌روزرسانی می‌کند و تست‌های واقعی برای رفتارهای امنیتی اضافه می‌کند. هدف این است که حتی اگر proxy دور زده شود، دادهٔ مدیریتی در دسترس نباشد و نشست‌ها یا لینک‌های مصرف‌شده قابل بازپخش نباشند.

## تغییرات اصلی

- احراز هویت مستقل برای CRM، گزارش‌های مدیریتی، فایل‌ها، فاکتور و تنظیمات MCP.
- نشست‌های تصادفی v2 با ابطال در خروج و تغییر رمز؛ نشست‌های قدیمی عمداً نامعتبر می‌شوند.
- محافظت CSRF با Origin/Fetch Metadata و redirectهای نسبی امن در برابر Host/X-Forwarded-Host جعلی.
- لینک آپلود یک‌بارمصرف و مقاوم به race؛ اعتبارسنجی data URL و MIME؛ دانلود امن HTML/SVG.
- محدودکنندهٔ اشتراکی در PostgreSQL؛ محدودیت هم‌زمان لینک‌های ورود و بازیابی رمز.
- بازیابی رمز تراکنشی، حداقل ۱۲ نویسه، و ابطال همهٔ نشست‌های مدیر پس از تغییر رمز.
- لینک ورود مشتری با تأیید POST صریح؛ GET اسکنر ایمیل توکن را مصرف نمی‌کند.
- فیلتر کامنت‌های تسک پس از لغو اشتراک‌گذاری؛ اعتبارسنجی لینک‌های خارجی و ایزوله‌سازی PDF Chrome.
- هدرهای امنیتی مرورگر و `no-store` برای پاسخ‌های حساس.
- به‌روزرسانی Next.js به 16.5.1 و رفع همهٔ هشدارهای npm audit (۰ آسیب‌پذیری).

## تست‌ها

- [x] `TEST_DATABASE_URL=... npm test` — 87/87 tests passed (10 files; 21 new security tests).
- [x] `npm audit` — 0 vulnerabilities.
- [x] `npx next typegen` — passed.
- [x] `npm exec tsc -- --noEmit --pretty false` — passed.
- [x] `npm run build` — passed.
- [x] Platform build/start and `/api/health` — passed.
- [x] Browser smoke test — login page, security headers and unauthenticated API checks.

## Migration / rollout

1. Back up the database, then apply `drizzle/0019_security_hardening.sql` (or run `deploy/migrate.sh`).
2. Configure `SESSION_SECRET` with at least 32 random characters and `APP_URL` with the canonical HTTPS origin.
3. Set `TRUST_PROXY=1` only if the trusted edge overwrites forwarded IP headers.
4. Deploy; existing sessions will require one new login. Upload links are now single-use.
5. Do not enable `CHROME_NO_SANDBOX` in production. Redact token query parameters from edge logs and rotate exposed MCP tokens.

## نحوهٔ اعمال در Cursor

1. فایل `rava-security-hardening.patch` را در ریشهٔ clone اصلی قرار دهید.
2. `git apply --check rava-security-hardening.patch` را اجرا کنید.
3. اگر موفق بود: `git apply rava-security-hardening.patch`.
4. migration را روی دیتابیس تست اعمال کنید و `npm test` را اجرا کنید.

جایگزین: bundle را با `git fetch /path/to/rava-security-hardening.bundle security/hardening:security/hardening` دریافت کنید و سپس `git switch security/hardening` کنید.

## محدوده و محدودیت

هیچ ایمیل واقعی ارسال نشده و هیچ سرور تولیدی تغییر نکرده است. تست‌ها روی PostgreSQL جداگانه اجرا شده‌اند. چرخش secretها و تنظیمات Cloudflare/nginx باید توسط مالک انجام شود. جزئیات کامل در `docs/security-audit.md` است.
