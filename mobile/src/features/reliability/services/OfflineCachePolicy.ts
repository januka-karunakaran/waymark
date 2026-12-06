/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.2: Explicit Offline Cache Policies & User-Partitioned Cache
 */

export type CachePolicyClass =
  | 'public_catalog'
  | 'user_private_read'
  | 'transactional_never_cache';

export interface CachePolicyConfig {
  policyClass: CachePolicyClass;
  maxAgeMs: number;
  allowOfflineDisplay: boolean;
  allowOfflineMutation: boolean;
  isLiveAvailability: boolean;
}

export const CACHE_POLICIES: Record<CachePolicyClass, CachePolicyConfig> = {
  public_catalog: {
    policyClass: 'public_catalog',
    maxAgeMs: 15 * 60 * 1000, // 15 minutes
    allowOfflineDisplay: true,
    allowOfflineMutation: false,
    isLiveAvailability: false
  },
  user_private_read: {
    policyClass: 'user_private_read',
    maxAgeMs: 5 * 60 * 1000, // 5 minutes
    allowOfflineDisplay: true,
    allowOfflineMutation: false,
    isLiveAvailability: false
  },
  transactional_never_cache: {
    policyClass: 'transactional_never_cache',
    maxAgeMs: 0,
    allowOfflineDisplay: false,
    allowOfflineMutation: false,
    isLiveAvailability: false
  }
};

const FORBIDDEN_CACHE_KEYS = [
  'qrCredential',
  'secureVerificationReference',
  'privateKey',
  'accessToken',
  'refreshToken',
  'serviceRoleKey'
];

export interface CachedRecord<T> {
  value: T;
  cachedAtMs: number;
  expiresAtMs: number;
  policyClass: CachePolicyClass;
  isStale: boolean;
  isLiveAvailability: false;
}

function containsSensitiveKey(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  for (const key of FORBIDDEN_CACHE_KEYS) {
    if (key in (value as Record<string, unknown>)) {
      return true;
    }
  }
  return false;
}

export class PartitionedOfflineCache {
  private readonly store = new Map<
    string,
    { value: unknown; cachedAtMs: number; expiresAtMs: number; policyClass: CachePolicyClass; userId: string }
  >();
  private readonly nowProvider: () => number;

  constructor(nowProvider: () => number = () => Date.now()) {
    this.nowProvider = nowProvider;
  }

  private buildKey(userId: string | null, resourceKey: string, policyClass: CachePolicyClass): string {
    const scope = policyClass === 'public_catalog' ? 'public' : (userId ?? 'guest');
    return `${scope}:${resourceKey}`;
  }

  set<T>(options: {
    userId: string | null;
    resourceKey: string;
    policyClass: CachePolicyClass;
    value: T;
  }): { stored: boolean; reason?: string } {
    const policy = CACHE_POLICIES[options.policyClass];
    if (!policy.allowOfflineDisplay) {
      return {
        stored: false,
        reason: `Policy '${options.policyClass}' prohibits offline caching.`
      };
    }

    if (options.policyClass === 'user_private_read' && (!options.userId || !options.userId.trim())) {
      return {
        stored: false,
        reason: 'User-private cache requires an authenticated userId.'
      };
    }

    if (containsSensitiveKey(options.value)) {
      return {
        stored: false,
        reason: 'Sensitive QR credentials, tokens, or signing keys cannot be persisted in offline cache.'
      };
    }

    const nowMs = this.nowProvider();
    const key = this.buildKey(options.userId, options.resourceKey, options.policyClass);
    this.store.set(key, {
      value: options.value,
      cachedAtMs: nowMs,
      expiresAtMs: nowMs + policy.maxAgeMs,
      policyClass: options.policyClass,
      userId: options.policyClass === 'public_catalog' ? 'public' : options.userId!
    });

    return { stored: true };
  }

  get<T>(options: {
    userId: string | null;
    resourceKey: string;
    policyClass: CachePolicyClass;
  }): CachedRecord<T> | null {
    if (options.policyClass === 'transactional_never_cache') {
      return null;
    }
    if (options.policyClass === 'user_private_read' && (!options.userId || !options.userId.trim())) {
      return null;
    }

    const key = this.buildKey(options.userId, options.resourceKey, options.policyClass);
    const entry = this.store.get(key);
    if (!entry) return null;

    const nowMs = this.nowProvider();
    return {
      value: entry.value as T,
      cachedAtMs: entry.cachedAtMs,
      expiresAtMs: entry.expiresAtMs,
      policyClass: entry.policyClass,
      isStale: nowMs > entry.expiresAtMs,
      isLiveAvailability: false
    };
  }

  clearUserPartition(userId: string): void {
    for (const [key, entry] of this.store.entries()) {
      if (entry.userId === userId) {
        this.store.delete(key);
      }
    }
  }

  clearAllUserPartitions(): void {
    for (const [key, entry] of this.store.entries()) {
      if (entry.policyClass !== 'public_catalog') {
        this.store.delete(key);
      }
    }
  }
}
