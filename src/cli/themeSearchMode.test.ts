import { expect, it } from 'vitest';
import { parseThemeSearchMode } from './themeSearchMode';

it('defaults to AI and accepts an explicit classic mode', () => {
  expect(parseThemeSearchMode()).toBe('ai');
  expect(parseThemeSearchMode('classic')).toBe('classic');
  expect(parseThemeSearchMode('ai')).toBe('ai');
  expect(() => parseThemeSearchMode('other')).toThrow('--theme-search must be classic or ai');
});
