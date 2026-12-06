# Feature 07.4 — Android/iOS Build & Staging Readiness

## 1. Expo & EAS Configuration
- **Config Validated:** `npx expo config --type public` passes for Expo SDK `52.0.0` (`waymark` scheme, `com.waymark.app` for Android & iOS, New Architecture enabled).
- **EAS Profiles (`mobile/eas.json`):**
  - `development`: `developmentClient: true`, `distribution: "internal"`, `EXPO_PUBLIC_APP_ENV=development` (recommended for physical-device testing instead of store Expo Go SDK 58).
  - `preview`: internal APK / ad-hoc distribution, `EXPO_PUBLIC_APP_ENV=staging`.
  - `production`: `EXPO_PUBLIC_APP_ENV=production` (no signing keys or secrets committed).

## 2. Deep-Link Routes & Notification Status
- **Scheme:** `waymark://` (`app.json` -> `experiments.typedRoutes: true`).
- **Supported Routes:** `/`, `/booking`, `/booking/catalog`, `/booking/checkout`, `/booking/history`, `/booking/tickets`, `/notifications`, `/notifications/preferences`.
- **Push Notifications:** Push registration & delivery remain **NOT CONFIGURED** for live APNs/FCM delivery (`PushDeliveryAdapter` fails closed until Expo/FCM/APNs credentials are provisioned).

## 3. Staging & Build Tool Gaps
- **Supabase Staging:** **NOT DEPLOYED / NOT TESTED** (isolated PostgreSQL 15 CI passes; remote staging project requires explicit environment provisioning).
- **Native Binary Builds (Android APK/AAB & iOS IPA):** **BLOCKED** locally (no local Android SDK, Xcode, or EAS account credentials configured in this environment).
