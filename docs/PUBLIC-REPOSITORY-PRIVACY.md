# سیاست جداسازی دادهٔ عمومی و خصوصی

## داده‌های مجاز در مخزن عمومی

- کد منبع، آزمون‌ها و داده‌های مصنوعی.
- تنظیمات نمونه و حدود ریسک عمومی که به‌تنهایی موجودی یا وضعیت واقعی مالک را آشکار نمی‌کنند.
- مستندات API و معماری بدون شناسهٔ حساب، رمز، توکن یا مبلغ شخصی.

## داده‌هایی که باید خصوصی بمانند

- مخارج ضروری، پس‌انداز و سرمایهٔ قابل‌اختصاص.
- موجودی ذخیرهٔ اضطراری، وجه نقد، ماندهٔ کارگزاری/صرافی و دارایی‌های جاری.
- تراکنش‌ها، قیمت تمام‌شده، سود و زیان و ارزش سبد.
- شناسه‌های حساب، اطلاعات ورود، کوکی نشست، API key و هر نوع Secret.

## مسیر ذخیره و دسترسی

- داده‌های شخصی در جدول‌های wealth_* در یک فضای D1 خصوصی نگهداری می‌شوند؛ هیچ مقدار شخصی در Migration یا فایل‌های مخزن قرار نمی‌گیرد.
- Worker اختصاصی iran-investment-private-state تنها مسیر برنامه‌ای دسترسی است و عملیات را به Queryهای ثابت و اعتبارسنجی‌شده محدود می‌کند.
- احراز هویت با GitHub OIDC انجام می‌شود: issuer و امضای GitHub، audience ثابت، شناسهٔ دقیق مخزن و مالک، شاخهٔ main، فایل Workflow مشخص، رویداد workflow_dispatch و زمان انقضا بررسی می‌شوند.
- شناسهٔ jti هر توکن ثبت می‌شود تا توکن بازپخش‌شده رد شود.
- Workflow فقط برای بررسی اتصال است؛ هیچ مبلغی را در لاگ، Summary یا Artifact منتشر نمی‌کند و ورودی مالی از کاربر نمی‌گیرد.
- مسیر health فقط وضعیت سرویس را می‌دهد و هیچ دادهٔ خصوصی برنمی‌گرداند. تمام مسیرهای خصوصی به توکن معتبر نیاز دارند.

## قواعد توسعه

1. هیچ مبلغ یا ماندهٔ واقعی را در فایل JSON عمومی، تست نمونه، Workflow input، Issue، Commit، لاگ یا Artifact قرار نده.
2. برای تست از داده‌های مصنوعی مشخص‌شده استفاده کن.
3. هر API جدید خصوصی باید اعتبارسنجی OIDC، محدودیت اندازهٔ بدنه، پاسخ no-store و جلوگیری از بازپخش داشته باشد.
4. دفترکل فقط append-only است؛ برای اصلاح، رویداد جبرانی بساز، نه حذف یا بازنویسی تاریخچه.
5. هیچ خروجی خصوصی را به گزارش عمومی GitHub Actions اضافه نکن.

## محدودیت تاریخچهٔ عمومی

حذف اعداد از فایل‌های جاری، نسخه‌های قدیمی Commitها را پاک نمی‌کند. تاریخچهٔ فعلی مخزن عمومی ممکن است نسخه‌های قبلی تنظیمات را در خود نگه داشته باشد. بازنویسی کامل Git history می‌تواند شاخه‌ها، PRها و cloneهای موجود را مختل کند؛ بنابراین بدون تصمیم مستقل انجام نمی‌شود. این مستندات تضمین نمی‌کنند که داده‌های قدیمی از تمام نسخه‌های عمومی و forkها پاک شده‌اند.

## OIDC trust boundary

The Worker binds authorization to the exact repository, repository owner, `main` ref, workflow file path, event type and token lifetime. It does not treat the repository name alone as proof of authorization.

**Important residual risk:** anyone who can change the trusted workflow on `main` and cause a manual run can change what that workflow does with its OIDC token. Therefore, permission to push to `main` is effectively permission to request access to the private profile and ledger. Protect `main`, keep write access restricted to the owner, and review every change to `.github/workflows/private-state-sync.yml` before running it. The Worker currently exposes no general SQL interface and uses fixed, bound queries only.
