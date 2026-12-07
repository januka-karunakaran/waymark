# Feature 10 — Environment Architecture

- **Environments**: `development`, `staging`, `production` (isolated Supabase projects and EAS build profiles).
- **Public vs Privileged**: Only `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are exposed to the mobile bundle.
