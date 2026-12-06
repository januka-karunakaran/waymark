# Feature 07.2 — Offline Support, Cache Policies & Network Recovery

## 1. Cache Classification & Expiry
| Policy Class | Scope | Max Age (TTL) | Offline Display | Live Availability? |
|---|---|---|---|---|
| `public_catalog` | Non-sensitive route/catalog summaries | 15 min | Allowed (marked `isLiveAvailability: false`) | **No** |
| `user_private_read` | Partitioned by `userId` (`${userId}:${key}`) | 5 min | Allowed for owning user only | **No** |
| `transactional_never_cache` | Bookings, payments, ticket issuance | 0 ms | **Prohibited** | **No** |

## 2. Offline Safety & Privacy Rules
- Stale public travel data is never presented as live departure seat availability.
- Offline clients cannot confirm bookings, retry payment charges, or mint local digital tickets.
- `PartitionedOfflineCache` rejects `qrCredential`, `secureVerificationReference`, `privateKey`, `accessToken`, `refreshToken`, and `serviceRoleKey`, and clears user partitions on logout/account switch.

## 3. Bounded Network Recovery
- `executeWithBoundedBackoff` retries only safe idempotent operations (`maxAttempts <= 3`), skips retries on 4xx client/conflict errors (`400`, `401`, `403`, `404`, `409`, `422`), and aborts if the auth epoch changes mid-flight.
- `NetworkReconnectCoordinator` enforces single-flight deduplication and a `5000ms` cooldown to prevent infinite refresh loops on flaky connections.
