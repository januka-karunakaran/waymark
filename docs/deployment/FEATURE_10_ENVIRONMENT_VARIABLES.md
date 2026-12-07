# Feature 10 — Environment Variables

| Variable | Scope | Secret? | Notes |
|---|---|---|---|
| `EXPO_PUBLIC_APP_ENV` | Mobile | No | `development` \| `staging` \| `production` |
| `EXPO_PUBLIC_SUPABASE_URL` | Mobile | No | Public Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Mobile | No | Public anon key (RLS enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions / CI | **Yes** | Never in mobile bundle |
