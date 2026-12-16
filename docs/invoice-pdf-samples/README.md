# نمونه‌های PDF فاکتور (دادهٔ ساختگی)

این پوشه فقط برای QA بصری و PR است؛ هیچ اطلاعات واقعی مشتری ندارد.

| فایل | سناریو |
|------|--------|
| `01-single-line-4b.pdf` | پیش‌فاکتور تک‌ردیفی، ۴٬۰۰۰٬۰۰۰٬۰۰۰ ریال |
| `02-multi-deduction.pdf` | چند ردیف، تخفیف، کسر ماده ۳۸ |
| `03-long-desc-partial-buyer.pdf` | خریدار ناقص، ۱۸ ردیف (چندصفحه) |
| `reference-final-preview.png` | تصویر مرجع طراحی (`~/Downloads/Rava-INV-1405-001-Final.pdf`) |

تولید مجدد:

```bash
npx tsx scripts/invoice/render-samples.mts
```