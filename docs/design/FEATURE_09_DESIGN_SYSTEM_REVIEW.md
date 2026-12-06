# Feature 09.1 — Design System & Common Component Polish

## Summary of Audit & Improvements
1. **Touch Targets (`>= 44dp` WCAG / Mobile HIG):**
   - `AppButton` (`sm` size raised from `38px` to `minHeight: 44` with `accessibilityState={{ disabled, busy }}`).
   - `BackButton` and `HeaderAction` raised from `40x40` to `minWidth: 44, minHeight: 44` with `hitSlop: 6`.
2. **Dynamic Font Scaling & Text Clipping Prevention:**
   - `AppHeader` switched from fixed `height` (`64`/`52`) to `minHeight` (`64`/`52`) so larger OS font sizes never clip header titles/subtitles.
   - `AppButton` label allows 2-line wrapping on scaled fonts; `AppText` preserves `allowFontScaling`.
3. **Accessibility Semantics & Live Regions:**
   - `AppInput` error copy uses `accessibilityRole="alert"` and `accessibilityLiveRegion="polite"` with `minHeight: 48` container.
   - `EmptyState`, `ErrorState`, `LoadingIndicator`, and `NetworkStatusBanner` expose `accessibilityRole` (`header`, `alert`, `progressbar`) and `accessibilityLiveRegion="polite"`.
4. **Screen & Keyboard Hygiene:**
   - `ScreenWrapper` enables `keyboardShouldPersistTaps="handled"` and `keyboardDismissMode="on-drag"` on scrollable screens.
   - `AppButton` uses subtle tactile scale feedback (`0.985`) on press.
