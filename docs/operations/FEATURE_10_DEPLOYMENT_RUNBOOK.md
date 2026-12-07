# Feature 10 — Deployment Runbook

1. Validate `npm run typecheck`, `npm run lint`, and `npm run test:ci` in `mobile/`.
2. Link Supabase staging, run `supabase db push`, and deploy Edge Functions.
3. Build `preview` APK / TestFlight IPA via `eas build`.
4. Never deploy to production without explicit owner approval.
