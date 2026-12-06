# Feature 08 — Store Billing Setup & EAS Requirements

- **Runtime**: Native Apple StoreKit / Google Play Billing requires an EAS development build or production binary; it is **not** functional inside Expo Go.
- **Configuration**: Store product IDs (`apple_product_id`, `google_product_id`) and provider credentials must be configured before enabling live purchases.
- **Safety**: Client purchase callbacks never grant Premium directly; entitlements are granted only after server-side verification.
