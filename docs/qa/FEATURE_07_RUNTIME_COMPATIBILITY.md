# Feature 07.1 — Expo Compatibility & Runtime Stability Report

## 1. Runtime & SDK Baseline
- **Expo SDK:** `~52.0.28` (`Dependencies are up to date` via `npx expo install --check`)
- **React Native:** `0.76.9` (aligned from `0.76.6` to match Expo SDK 52 matrix)
- **React:** `18.3.1`
- **Expo Router:** `~4.0.17`
- **Direct Runtime Additions:** `expo-asset` (`~11.0.5`) added to `mobile/package.json` and `mobile/app.json` (`plugins`) to resolve Metro asset resolution failures.

## 2. Expo SDK 52 vs Expo Go SDK 58 Decision
- **Decision:** Keep Expo SDK 52 (`~52.0.28`) for Feature 07 instead of performing an unverified jump to SDK 58.
- **Rationale:** Jumping 6 major SDK versions (`52 -> 58`) requires multi-step React Native, Metro, New Architecture, and native module migrations (`expo-router`, `expo-secure-store`, `@react-native-community/netinfo`, `react-native-screens`, `react-native-reanimated` if added).
- **Recommended Testing Path:** Use an Expo Development Build (`expo-dev-client` / EAS development profile) rather than store-distributed Expo Go SDK 58 when testing on physical Android/iOS devices.

## 3. Dependency Vulnerability Audit (`mobile/package-lock.json`)
- **Production Audit (`npm audit --omit=dev`):** `45` vulnerabilities (`2` critical, `5` high, `37` moderate, `1` low); `69` total across all dependencies.
- **`npm audit fix` Assessment:** Running `npm audit fix` resolved `cross-spawn` and `1` low advisory locally, but pulled a nested `expo@58.1.1` / `metro@0.88.1` transitive tree into `package-lock.json` that failed `npm ci` on Linux CI (`Node 20`). Reverted to a clean `npm install --package-lock-only` lockfile matching `mobile/package.json` so `npm ci` succeeds deterministically on CI.
- **Remaining Advisories (`tar`/`cross-spawn` critical, `@xmldom/xmldom` high, `glob`/`uuid`/`postcss`/`terser` moderate):** Transitive build/CLI-time dependencies inside `expo` / `@expo/cli` / `@expo/plist` / `xcode` / `react-native` codegen constrained by Expo SDK 52 peer requirements; resolving them requires breaking major upgrades (`expo@58.1.1` / `react-native@0.88.1`). They are NOT shipped in the runtime mobile JS bundle.

## 4. Runtime & Test Stability Hardening
- Hardened `mobile/src/hooks/useNetworkStatus.ts` with an `isMounted` guard and `.catch()` handler on `NetInfo.fetch()` to prevent post-unmount state updates and unhandled promise rejections.
- Updated `.github/workflows/mobile-ci.yml` and `.github/workflows/supabase-db-qa.yml` to run full CI on stacked `feature/sathu-07-*` branches.
