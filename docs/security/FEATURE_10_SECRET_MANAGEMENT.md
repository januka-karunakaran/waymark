# Feature 10 — Secret Management

- Never commit `.env` files or real credentials.
- `SUPABASE_SERVICE_ROLE_KEY`, payment webhook secrets, and signing keys must live exclusively in Supabase Edge Function secrets or GitHub Actions encrypted secrets.
