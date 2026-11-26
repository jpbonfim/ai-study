import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The web app imports the Capacitor JavaScript APIs, while `cap sync` registers native plugins
 * from apps/mobile's dependencies: both must list the same plugins with the same versions, or
 * the APK ships a native side that does not match the JavaScript calling it.
 */
type Manifest = { dependencies?: Record<string, string> };

const read = (path: string) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8')) as Manifest;
const capacitorDeps = (manifest: Manifest) =>
  Object.fromEntries(Object.entries(manifest.dependencies ?? {}).filter(([name]) => name.startsWith('@capacitor/')));

describe('Capacitor dependencies', () => {
  it('match between apps/web and apps/mobile', () => {
    const web = capacitorDeps(read('../../web/package.json'));
    const mobile = capacitorDeps(read('../package.json'));
    delete mobile['@capacitor/android'];
    expect(Object.keys(web).length).toBeGreaterThan(0);
    expect(web).toEqual(mobile);
  });
});
