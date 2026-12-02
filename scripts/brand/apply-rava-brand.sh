#!/usr/bin/env bash
# برند راوا را از ریپوی rava-brand به Rava CRM می‌آورد.
#
#   bash scripts/brand/apply-rava-brand.sh [path-to-rava-brand]   # پیش‌فرض: RAVA_BRAND_DIR یا ../../marketing/rava-brand
#
# ۱) sync-to-product.sh نسخهٔ پین‌شده را در brand/rava/ می‌گذارد (+ brand.lock).
# ۲) این اسکریپت فایل‌ها را جایی می‌گذارد که اپ سرو می‌کند. فایل‌های مقصد را دستی ویرایش نکن.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BRAND_REPO="${1:-${RAVA_BRAND_DIR:-$ROOT/../../marketing/rava-brand}}"
[ -f "$BRAND_REPO/scripts/sync-to-product.sh" ] || { echo "rava-brand not found at $BRAND_REPO" >&2; exit 1; }

bash "$BRAND_REPO/scripts/sync-to-product.sh" "$ROOT" crm brand/rava
B="$ROOT/brand/rava"
PUB="$ROOT/public"
mkdir -p "$PUB/brand" "$PUB/fonts" "$ROOT/.claude/rules" "$ROOT/.claude/skills"

cp "$B/app-icons/favicon.ico"           "$PUB/favicon.ico"
cp "$B/app-icons/favicon-16.png"        "$PUB/favicon-16x16.png"
cp "$B/app-icons/favicon-32.png"        "$PUB/favicon-32x32.png"
cp "$B/app-icons/apple-touch-icon.png"  "$PUB/apple-touch-icon.png"
cp "$B/app-icons/icon-192.png"          "$PUB/brand/icon-192.png"
cp "$B/app-icons/icon-512.png"          "$PUB/brand/icon-512.png"
cp "$B/app-icons/icon-maskable-512.png" "$PUB/brand/icon-maskable-512.png"
cp "$B/app-icons/favicon.svg"           "$ROOT/src/app/icon.svg"
cp "$B/logos/crm/mark.svg"              "$PUB/brand/mark.svg"
cp "$B/logos/crm/mark-compact.svg"      "$PUB/brand/mark-compact.svg"
cp "$B/logos/crm/mark-reverse.svg"      "$PUB/brand/mark-reverse.svg"
cp "$B/app-icons/email-logo.png"        "$PUB/brand/email-logo.png"
cp "$B/logos/rava/lockup.svg"           "$PUB/brand/rava-lockup.svg"   # invoice PDF header (issuer is Rava Holding)
cp "$B/motion/rava-inline.svg"           "$PUB/brand/rava-inline.svg"

cp "$B/agent/rules/rava-visual-identity.mdc" "$ROOT/.claude/rules/rava-visual-identity.mdc"
rm -rf "$ROOT/.claude/skills/rava-brand-system"
cp -R "$B/agent/skills/rava-brand-system" "$ROOT/.claude/skills/rava-brand-system"
echo "rava-brand applied to Rava CRM"
