import { describe, expect, it } from 'vitest';
import { resolveTheme } from '../src/preferences/document-preferences';

describe('resolveTheme', () => {
  it('follows the device for the automatic theme', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('paper');
  });

  it('keeps a fixed theme whatever the device uses', () => {
    for (const systemPrefersDark of [true, false]) {
      expect(resolveTheme('paper', systemPrefersDark)).toBe('paper');
      expect(resolveTheme('dark', systemPrefersDark)).toBe('dark');
      expect(resolveTheme('oled', systemPrefersDark)).toBe('oled');
    }
  });
});
