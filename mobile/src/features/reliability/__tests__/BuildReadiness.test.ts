/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.4: Android/iOS Build & Staging Readiness Tests
 */

import fs from 'fs';
import path from 'path';
import appJson from '../../../../app.json';
import easJson from '../../../../eas.json';

describe('Feature 07.4 — Android/iOS Build & Staging Readiness', () => {
  it('TC-07.4-01: defines development, preview, and production EAS build profiles without secrets', () => {
    expect(easJson.build.development.developmentClient).toBe(true);
    expect(easJson.build.preview.distribution).toBe('internal');
    expect(easJson.build.production.env.EXPO_PUBLIC_APP_ENV).toBe('production');

    const serialized = JSON.stringify(easJson);
    expect(serialized).not.toMatch(/service_role|sk_live|private_key/i);
  });

  it('TC-07.4-02: verifies required app.json identifiers, deep-link scheme, and icon/splash assets exist', () => {
    expect(appJson.expo.android.package).toBe('com.waymark.app');
    expect(appJson.expo.ios.bundleIdentifier).toBe('com.waymark.app');
    expect(appJson.expo.scheme).toBe('waymark');

    const mobileRoot = path.resolve(__dirname, '../../../..');
    for (const relAsset of [
      appJson.expo.icon,
      appJson.expo.splash.image,
      appJson.expo.android.adaptiveIcon.foregroundImage,
      appJson.expo.web.favicon
    ]) {
      expect(fs.existsSync(path.join(mobileRoot, relAsset))).toBe(true);
    }
  });
});
