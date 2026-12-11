# گزارش ممیزی و رفع مشکلات امنیتی — Rava CRM

**مخزن:** `rava-holding/rava-crm` · **شاخه پیشنهادی:** `security/hardening-audit`
**تاریخ:** ۲۰۲۶ · **دامنه:** کد اپلیکیشن (App Router، API Routeها، پروکسی، کتابخانه‌ها، پایگاه داده)

---

## خلاصه اجرایی

مخزن از نظر امنیتی نسبت به میانگین پروژه‌های مشابه وضعیت خوبی دارد: احراز هویت پورتال مشتری، جداسازی فضای PERSONAL،
حذف هویت تیم اجرایی از خروجی‌های مشتری، escape کامل HTML در PDF/ایمیل و پارامتری‌بودن کوئری‌های Drizzle درست پیاده شده‌اند.
با این حال **۱۲ مورد قابل رفع** پیدا شد که مهم‌ترین‌ها عبارت‌اند از: تزریق هدر Host و ریدایرکت باز، نبود هدرهای امنیتی
(کلیک‌جکینگ/XSS در فایل‌های آپلودی)، پذیرش رمز پیش‌فرض `change-me`، امکان replay لینک آپلود، محدودسازی نرخ ورود قابل دور زدن
و نبود سقف حجم بدنه درخواست‌ها.

همه موارد زیر **رفع و با تست خودکار و تست دستی HTTP تأیید شده‌اند**:

| # | شدت | عنوان | فایل‌های اصلی | وضعیت |
|---|-----|-------|----------------|--------|
| S-01 | بالا | تزریق هدر Host / ریدایرکت باز در `redirectTo` و پروکسی | `src/lib/redirect.ts`, `src/lib/security.ts`, `src/proxy.ts` | ✅ رفع شد |
| S-02 | بالا | نبود هدرهای امنیتی (CSP، X-Frame-Options، HSTS، nosniff، Referrer) | `next.config.ts` | ✅ رفع شد |
| S-03 | بالا | سرو فایل‌های آپلودی با MIME دلخواه (XSS ذخیره‌شده / sniff) و کش خصوصی | `src/app/api/files/[id]/route.ts`, `src/lib/security.ts` | ✅ رفع شد |
| S-04 | بالا | لینک آپلود امضاشده تا ۱۵ دقیقه قابل استفاده مجدد (replay) | `src/lib/auth.ts`, `src/app/api/upload/[token]/route.ts`, `src/lib/confirm.ts` | ✅ رفع شد |
| S-05 | بالا | پذیرش `ADMIN_PASSWORD=change-me` و رمزهای پیش‌فرض/کوتاه | `src/lib/auth.ts`, `src/lib/admin-auth.ts`, `src/lib/security.ts`, `.env.example` | ✅ رفع شد |
| S-06 | متوسط | محدودکننده ورود نامحدود در حافظه + دور زدن با `X-Forwarded-For` جعلی | `src/lib/rate-limit.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/client/login/route.ts` | ✅ رفع شد |
| S-07 | متوسط | نبود سقف حجم بدنه در آپلود و JSON (مصرف حافظه / DoS) | `src/app/api/upload/[token]/route.ts`, `src/app/api/crm/route.ts`, `src/app/api/client/action/route.ts` | ✅ رفع شد |
| S-08 | متوسط | نبود بررسی Origin و Content-Type در APIهای تغییردهنده (دفاع لایه‌ای CSRF) | `src/app/api/crm/route.ts`, `src/app/api/client/action/route.ts` | ✅ رفع شد |
| S-09 | متوسط | پرچم `Secure` کوکی بر پایه `NODE_ENV` و پاک‌سازی ناقص کوکی در خروج | `src/lib/security.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/client/verify/route.ts` | ✅ رفع شد |
| S-10 | متوسط | نبود محدودیت روی `POST /api/auth/reset` و هزینه scrypt با ورودی بزرگ | `src/app/api/auth/reset/route.ts`, `src/lib/admin-auth.ts` | ✅ رفع شد |
| S-11 | پایین | `GET /api/client/verify` بدون سقف طول توکن/نرخ | `src/app/api/client/verify/route.ts` | ✅ رفع شد |
| S-12 | پایین | نشت توکن لینک جادویی/URL مخفی MCP از طریق Referer | `next.config.ts` (Referrer-Policy) + `no-store` در مسیرها | ✅ رفع شد |

**نتیجه تست‌ها:** `91 passed` (شامل ۲۵ تست امنیتی جدید) — پیش از تغییرات: `66 passed`.
**بیلد:** `next build` موفق. **Typecheck:** بدون خطا.

---

## شرح موارد و اصلاحات

### S-01 — تزریق هدر Host و ریدایرکت باز (High)
`redirectTo` هدرهای `X-Forwarded-Host` / `Host` را بدون اعتبارسنجی در `Location` می‌گذاشت. اگر اپ مستقیم در دسترس باشد
(یا پروکسی این هدر را پاس بدهد) مهاجم می‌تواند کاربر را به دامنه خودش بفرستد؛ همین الگو در ریدایرکت http→https پروکسی هم بود.

**اصلاح:** ماژول `src/lib/security.ts`:
- `normalizeHost()` فقط `host[:port]` معتبر را می‌پذیرد (کاراکترهای کنترلی، `/ \ @ ? #` رد می‌شوند).
- `trustedHosts()` فقط میزبان‌های `APP_URL`، `ALLOWED_HOSTS`، `PUBLIC_APP_URL` و localhost را مجاز می‌داند.
- `trustedOrigin()` هدر `X-Forwarded-Host` را تنها در صورت allow-list بودن یا برابر بودن با `Host` می‌پذیرد.
- `safePath()` مسیرهای `//evil.com`، `/\evil.com`، `https://evil.com` و `javascript:` را رد می‌کند.
- پروکسی دیگر Host خام را در `Location` نمی‌گذارد.

**تأیید:** تست واحد + درخواست واقعی:
`POST /api/auth/login` با `X-Forwarded-Host: evil.example` → `location: https://localhost:3000/login?error=wrong` (بدون بازتاب دامنه مهاجم).

### S-02 — هدرهای امنیتی (High)
هیچ هدر امنیتی وجود نداشت؛ HTMLهای مستقل (`/api/invoice?html=1`، PDF) و پنل ادمین قابل frame شدن بودند و Referer
می‌توانست توکن لینک جادویی را به مقصد بیرونی بفرستد.

**اصلاح:** `next.config.ts` برای `/(.*)`:
`Content-Security-Policy` (با `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`)،
`X-Frame-Options: DENY`، `X-Content-Type-Options: nosniff`، `Referrer-Policy: no-referrer`،
`Permissions-Policy`، `Cross-Origin-Opener-Policy`، `Cross-Origin-Resource-Policy`، `Strict-Transport-Security`.
برای `/api/files/:id` یک CSP سخت‌گیرانه‌تر (`sandbox`) هم اضافه شد؛ مرورگر همه CSPها را با هم (اشتراک) اعمال می‌کند.

**تأیید:** هدرها روی `/login` و دانلود فایل با curl دیده شدند.

### S-03 — فایل‌های آپلودی (High)
`Content-Type` از ورودی کاربر و `Content-Disposition` ساده با کش `private, max-age=3600` سرو می‌شد. فایل HTML/SVG آپلودشده
می‌توانست در همان origin اجرا شود (XSS ذخیره‌شده) و نسخه‌ای در کش مرورگر بماند.

**اصلاح:**
- `safeDownloadHeaders()`: همیشه `attachment`، MIMEهای فعال (HTML/XHTML/SVG/JS/XML) به `application/octet-stream` تبدیل
  می‌شوند، `nosniff`، CSP sandbox، `no-store`.
- `sanitizeFileName()`: حذف مسیرها/کاراکترهای کنترلی/نقطه اولیه (جلوگیری از path traversal و header injection).
- آپلود لینک‌دار: فایل‌های HTML/SVG/JS با `415` رد می‌شوند و فایل‌های قدیمی موجود هم به‌صورت octet-stream دانلود می‌شوند.

**تأیید:** آپلود `evil.html` → `415`؛ فایل PDF → `201`؛ دانلود با `Content-Disposition: attachment`، `nosniff`، `no-store`؛
ردیف HTML قدیمی در دیتابیس → `application/octet-stream`.

### S-04 — Replay لینک آپلود (High)
توکن `upload` فقط امضا و انقضا داشت و تا ۱۵ دقیقه هر تعداد بار قابل استفاده بود.

**اصلاح:** توکن شامل `nonce` تصادفی شد و مسیر آپلود آن را به‌صورت اتمیک در جدول موجود `mcp_confirm_used` مصرف می‌کند
(`claimNonce`, `onConflictDoNothing`). بدون migration جدید. استفاده دوم → `401`.

**تأیید:** تست واحد single-use؛ آپلود دوم با همان توکن در محیط واقعی پیام «قبلاً استفاده شده» می‌دهد.

### S-05 — رمز عبور پیش‌فرض/ضعیف (High)
`.env.example` مقدار `ADMIN_PASSWORD=change-me` داشت و `checkPassword` هر رمزی را می‌پذیرفت؛ حداقل طول reset هم ۸ بود.

**اصلاح:**
- `passwordProblem()`: حداقل ۱۲ نویسه، حداکثر ۱۲۸، رد لیست رمزهای پیش‌فرض (`change-me`, `password1234`, …) و برابری با `SESSION_SECRET`.
- `envPasswordProblem()`: `ADMIN_PASSWORD` خالی/کوتاه‌تر از ۸/پیش‌فرض را در ورود رد می‌کند (بدون سخت‌گیری روی رمزهای موجود ۸+).
- `.env.example` بدون رمز پیش‌فرض + راهنمای `openssl rand`.
- صفحه reset پیام اختصاصی برای رمز ضعیف نشان می‌دهد و `minLength` را ۱۲ می‌کند.

**تأیید:** تست واحد + فلوی واقعی reset (رمز کوتاه رد و توکن مصرف نشد؛ رمز قوی ذخیره و ورود موفق شد).

### S-06 — محدودسازی نرخ ورود (Medium)
`Map` قدیمی هرگز پاک نمی‌شد (رشد نامحدود حافظه) و کلید آن `x-forwarded-for[0]` بود که با هدر جعلی قابل تغییر است.

**اصلاح:** `src/lib/rate-limit.ts`: پنجره ثابت با انقضا، سقف تعداد کلید (`maxKeys`) و حذف قدیمی‌ترین، resolve آی‌پی
با `cf-connecting-ip` یا **آخرین** hop قابل اعتماد، و سقف **global** (۸ در هر آی‌پی / ۶۰ کل / ۱۵ دقیقه). فقط تلاش‌های ناموفق
شمارش می‌شوند و ورود موفق شمارنده آی‌پی را صفر می‌کند.

**تأیید:** ۸ تلاش ناموفق سپس قفل با `Retry-After` و پیام `error=locked` (حتی با رمز صحیح).

### S-07 / S-08 — سقف بدنه و CSRF (Medium)
`request.json()` و `formData()` بدون سقف حافظه بدنه را می‌خواندند؛ همچنین APIهای تغییردهنده فقط به SameSite=Lax تکیه داشتند.

**اصلاح:** `readBodyWithLimit()` بدنه را استریم و بر اساس بایت واقعی محدود می‌کند (آپلود ۵MB+، JSON ۱۰MB، اکشن مشتری ۶۴KB).
`isCrossOrigin()` و `requireJson()` در `/api/crm` و `/api/client/action`.

**تأیید:** آپلود ۶MB → `413`؛ JSON از Origin مهاجم → `403`؛ `text/plain` → `415`؛ درخواست هم‌مبدأ → پاسخ منطقی.

### S-09 — کوکی نشست (Medium)
`secure` فقط با `NODE_ENV=production` تعیین می‌شد (در استقرار TLS با NODE_ENV اشتباه ناامن، و در پیش‌نمایش HTTP محلی غیرقابل استفاده)
و حذف کوکی در خروج پرچم‌های ست‌شده را تکرار نمی‌کرد. مسیر خروج هم پشت احراز هویت بود.

**اصلاح:** `isHttps(request)` بر اساس `x-forwarded-proto` / `cf-visitor` / URL و fallback امن؛
`sessionCookieOptions()` با `HttpOnly`, `SameSite=Lax`, `Path=/`, `Priority=high`, `Secure` هوشمند.
حذف کوکی با همان پرچم‌ها و افزودن `logout` به مسیرهای عمومی پروکسی.

**تأیید:** `Set-Cookie` بدون `Secure` روی HTTP محلی و با `Secure` وقتی `X-Forwarded-Proto: https` بود.

### S-10 / S-11 — مقاوم‌سازی reset و لینک جادویی (Medium/Low)
`POST /api/auth/reset` و `GET /api/client/verify` محدودیت نرخ نداشتند؛ `verifyHash` هر طول رمز را به scrypt می‌داد.

**اصلاح:** محدودکننده روی reset (۱۰/۱۵ دقیقه برای هر آی‌پی + سقف کل)، سقف طول توکن ۲۵۶، اعتبارسنجی هش ذخیره‌شده،
سقف ۱۲۸ نویسه برای رمز، `no-store` و `Retry-After`. مسیر verify: سقف توکن و ۳۰ تلاش در ۱۵ دقیقه برای هر آی‌پی.

---

## موارد بررسی‌شده و سالم (Negative findings)

- **SQL Injection:** تمام کوئری‌ها Drizzle/پارامتری؛ تنها `sql` خام، `select 1` در health و truncate تست‌هاست.
- **دسترسی پورتال مشتری:** `clientUser(email, companyId)` در همه مسیرهای `/api/client/*` اعمال می‌شود
  (`getClientReport`, `approveMonth`, `addClientComment`, `clientToggleTask`), بنابراین IDOR شرکت‌های دیگر بسته است.
- **حریم PERSONAL و هویت تیم اجرایی:** تست‌های موجود (`client-report-privacy`, `personal-task-privacy`) پاس می‌شوند؛
  خروجی مشتری از `buildClientReport`/`sharedTasks` ساخته می‌شود و `person` حذف می‌شود.
- **MCP:** توکن با `safeEqual` مقایسه و طول حداقل ۲۴ اجباری است؛ `confirm_token` به ابزار + digest آرگومان‌ها بسته، ۱۰ دقیقه‌ای و یک‌بارمصرف است.
- **XSS در PDF/ایمیل/فاکتور:** همه فیلدهای کاربر با `esc`/`ltr`/اعداد فرمت‌شده درج می‌شوند؛ `dangerouslySetInnerHTML` فقط برای اسکریپت ثیم است.
- **بدون Secret در مخزن:** `.env` در `.gitignore` است و فقط `.env.example` (بدون مقدار) نسخه‌بندی می‌شود.
- **CSRF روی MCP/آپلود:** توکن‌محور و بدون کوکی؛ مسیرهای ادمین `SameSite=Lax` + بررسی Origin جدید.
- **آپلود/پردازش فایل:** `pdftotext` با مسیر تولیدشده خود سرور اجرا می‌شود (نه ورودی کاربر) و در پوشه موقت پاک می‌شود.

---

## ریسک‌های باقی‌مانده (نیازمند تصمیم محصول/زیرساخت)

1. **ابطال نشست پس از تغییر رمز:** کوکی نشست stateless است؛ نشست‌های قدیمی تا انقضا (۳۰ روز) معتبر می‌مانند.
   پیشنهاد: جدول `session_version`/`revoked_sessions` و بررسی آن در `proxy` (یا کوتاه‌کردن عمر نشست یا چرخش `SESSION_SECRET`).
2. **توکن MCP در مسیر URL** برای کانکتورهای بدون هدر (Claude.ai/ChatGPT) طراحی شده؛ در لاگ پروکسی/تاریخچه دیده می‌شود.
   `Referrer-Policy: no-referrer` اضافه شد؛ برای کاهش بیشتر، فقط `Authorization: Bearer` را مجاز کنید.
3. **CSP شامل `'unsafe-inline'` در script-src** است چون Next و اسکریپت ثیم inline هستند؛ در آینده با nonce/hash سخت‌تر شود.
4. **`--no-sandbox` برای Chromium در تولید PDF** برای اجرا در کانتینر لازم است؛ توصیه: کانتینر ایزوله/کاربر غیر root و محدودیت شبکه.
5. **Rate limit درون‌پروسه‌ای** است؛ در استقرار چندنمونه‌ای باید Redis/DB استفاده شود.
6. **بدون تست نفوذ پویا روی MCP با LLM**؛ تست‌های این ممیزی روی HTTP و توابع کتابخانه‌ای متمرکزند.

---

## راهنمای استقرار اصلاحات

1. **بدون migration جدید** است (از جدول `mcp_confirm_used` برای nonce لینک آپلود استفاده می‌شود).
2. مقادیر محیطی را تنظیم کنید:
   ```bash
   ADMIN_PASSWORD="$(openssl rand -base64 24)"   # حداقل ۱۲ نویسه؛ مقدار change-me دیگر پذیرفته نمی‌شود
   SESSION_SECRET="$(openssl rand -hex 32)"
   # فقط اگر دامنه‌های دیگری هم سرویس می‌دهند:
   ALLOWED_HOSTS="crm.example.com,www.example.com"
   ```
3. `npm ci && npm run build && npm test` سپس ری‌استارت سرویس.
4. اگر ورود با رمز فعلی ممکن نشد: رمز env را به مقدار قوی تغییر دهید یا از `/login/forgot` (با SMTP تنظیم‌شده) رمز تازه بگذارید.
5. بررسی سریع پس از استقرار:
   ```bash
   curl -sI https://crm.example.com/login | grep -Ei 'content-security|x-frame|x-content|referrer|strict-transport'
   curl -s -o /dev/null -w '%{http_code}\n' https://crm.example.com/api/crm   # باید 401 باشد
   ```
6. **Rollback:** بازگرداندن commit، یا `git revert`؛ هیچ تغییر دیتابیسی لازم نیست.

---

## شواهد تست

```
$ npm test
Test Files  10 passed (10)
Tests       91 passed (91)     # 66 تست قبلی + 25 تست امنیتی جدید

$ npx next typegen      ✓ Types generated successfully
$ npm exec tsc --noEmit  (بدون خطا)
$ npm run build          ✓ Compiled successfully
```

تست‌های دستی HTTP (سرور production محلی) — خلاصه خروجی‌ها:

```
unauth /api/crm                              401
forged cookie                                401
authenticated /api/crm                       200
cross-origin JSON /api/crm                   403
text/plain /api/crm                          415
invalid upload token                         401
HTML upload                                  415
6MB upload                                   413
PDF download      attachment + nosniff + no-store + CSP
legacy HTML row   application/octet-stream
login with X-Forwarded-Host: evil.example    Location روی APP_URL (بدون evil)
8 failed logins                              303 ?error=locked + Retry-After
reset weak password                          303 ?error=short و توکن مصرف نشد
reset strong password                        ستور شد و ورود با رمز جدید موفق
token replay                                 رمز جدید پذیرفته نشد / لینک نامعتبر
```
