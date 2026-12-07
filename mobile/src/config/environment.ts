export type AppEnvironment = 'development' | 'staging' | 'production';

export interface PublicRuntimeConfig {
  appEnv: AppEnvironment;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  isSupabaseConfigured: boolean;
}

const VALID_ENVS = new Set<AppEnvironment>(['development', 'staging', 'production']);

export function resolveAppEnvironment(raw?: string | null): AppEnvironment {
  if (raw && VALID_ENVS.has(raw as AppEnvironment)) {
    return raw as AppEnvironment;
  }
  return 'development';
}

export function getPublicRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): PublicRuntimeConfig {
  const appEnv = resolveAppEnvironment(env.EXPO_PUBLIC_APP_ENV);
  const supabaseUrl = env.EXPO_PUBLIC_SUPABASE_URL?.trim() || null;
  const supabaseAnonKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() || null;

  return {
    appEnv,
    supabaseUrl,
    supabaseAnonKey,
    isSupabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
  };
}
