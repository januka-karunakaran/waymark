# Feature 10 — Backend Operations Runbook

1. Link staging project: `supabase link --project-ref <STAGING_REF>`
2. Push migrations: `supabase db push`
3. Run pgTAP suite: `supabase test db`
4. Deploy Edge Functions with `--no-verify-jwt` only for signed webhook endpoints (`payment-webhooks`, `subscription-webhooks`).
5. Never run `supabase db reset` against staging or production.
