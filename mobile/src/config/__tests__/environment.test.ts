import { getPublicRuntimeConfig, resolveAppEnvironment } from '../environment';

describe('Feature 10.1 — Environment Configuration', () => {
  it('resolves valid environments and defaults unknown values to development', () => {
    expect(resolveAppEnvironment('staging')).toBe('staging');
    expect(resolveAppEnvironment('production')).toBe('production');
    expect(resolveAppEnvironment('invalid')).toBe('development');
    expect(resolveAppEnvironment(undefined)).toBe('development');
  });

  it('reports unconfigured Supabase when public env vars are missing', () => {
    const cfg = getPublicRuntimeConfig({});
    expect(cfg.appEnv).toBe('development');
    expect(cfg.isSupabaseConfigured).toBe(false);
    expect(cfg.supabaseUrl).toBeNull();
  });

  it('reports configured Supabase only when both URL and anon key are present', () => {
    const cfg = getPublicRuntimeConfig({
      EXPO_PUBLIC_APP_ENV: 'staging',
      EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-placeholder',
    });
    expect(cfg.appEnv).toBe('staging');
    expect(cfg.isSupabaseConfigured).toBe(true);
  });
});
