import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import app from '../app.json';

const require = createRequire(import.meta.url);
const { patchMainActivity } = require('../plugins/health-connect-rationale.js') as {
  patchMainActivity: (src: string) => string;
};

const TEMPLATE = `package studio.dfrnt.parabolic

import android.os.Bundle
import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"
}
`;

describe('Health Connect privacy link', () => {
  it('turns both Health Connect launches into the in-app link before React Native reads them', () => {
    const out = patchMainActivity(TEMPLATE);
    expect(out).toContain('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE');
    expect(out).toContain('android.intent.action.VIEW_PERMISSION_USAGE');
    expect(out).toContain('parabolic://health-connect');
    // rewrite runs before super in both entry points
    expect(out.indexOf('parabolicHealthRationale(intent)')).toBeLessThan(out.indexOf('super.onCreate'));
    expect(out).toMatch(/parabolicHealthRationale\(intent\)\n\s+super\.onNewIntent/);
  });

  it('is safe to run twice and keeps the class closed', () => {
    const once = patchMainActivity(TEMPLATE);
    expect(patchMainActivity(once)).toBe(once);
    expect(once.trimEnd().endsWith('}')).toBe(true);
  });

  it('refuses a MainActivity it cannot patch', () => {
    expect(() => patchMainActivity('class MainActivity {}')).toThrow(/onCreate/);
  });

  it('is registered in app.json, and the link uses the app scheme', () => {
    expect(app.expo.plugins).toContain('./plugins/health-connect-rationale');
    expect(app.expo.scheme).toBe('parabolic');
  });
});
