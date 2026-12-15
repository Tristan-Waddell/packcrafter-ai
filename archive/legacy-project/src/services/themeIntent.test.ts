import { describe, it, expect, vi } from 'vitest';

// Mock env module before themeIntent is imported — env.ts throws at load if vars are missing
vi.mock('../env', () => ({
  env: {
    ANTHROPIC_API_KEY: 'test-key',
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_ANON_KEY: 'test-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    STRIPE_SECRET_KEY: 'sk_test_key',
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
    STRIPE_PRICE_ID: 'price_test',
    PORT: '3000',
    NODE_ENV: 'test',
  },
}));

import { interpretTheme } from './themeIntent';

describe('interpretTheme', () => {
  describe('pillar detection', () => {
    it('should identify a single pillar from a matching keyword', () => {
      const result = interpretTheme('tech automation factory');
      expect(result.pillars).toContain('tech');
    });

    it('should identify two pillars when theme contains keywords for two categories', () => {
      const result = interpretTheme('tech automation magic spells');
      expect(result.pillars).toContain('tech');
      expect(result.pillars).toContain('magic');
      expect(result.pillars.length).toBe(2);
    });

    it('should only return up to 2 pillars even with many keyword matches', () => {
      // tech, magic, farming all get hits
      const result = interpretTheme('tech automation machine magic spell farming harvest');
      expect(result.pillars.length).toBeLessThanOrEqual(2);
    });

    it('should return empty pillars and set exploration weight bias when no keywords match', () => {
      const result = interpretTheme('xyz abc def completely unknown words');
      expect(result.pillars).toHaveLength(0);
      // fallback weight bias should be set
      expect(result.weightBias['exploration']).toBe(0.7);
    });
  });

  describe('secondary pillar detection', () => {
    it('should populate secondary pillars with rank 3-5 categories', () => {
      // tech=3 hits, magic=2 hits, farming=1 hit → tech+magic are pillars, farming is secondary
      const result = interpretTheme('tech automation machine magic spell farming');
      expect(result.pillars).toContain('tech');
      expect(result.pillars).toContain('magic');
      expect(result.secondary).toContain('farming');
    });
  });

  describe('banned keyword extraction', () => {
    it('should extract banned categories from "no*" tokens', () => {
      const result = interpretTheme('tech automation nomagic');
      expect(result.banned).toContain('magic');
    });

    it('should not include the full "no*" token itself in banned — only the suffix', () => {
      const result = interpretTheme('tech automation nomagic');
      expect(result.banned).not.toContain('nomagic');
    });
  });

  describe('text normalization', () => {
    it('should filter out stop words like "the", "a", "with", "and"', () => {
      const withStop = interpretTheme('the tech and automation with magic');
      const withoutStop = interpretTheme('tech automation magic');
      // Results should be equivalent despite stop words
      expect(withStop.pillars.sort()).toEqual(withoutStop.pillars.sort());
    });

    it('should filter tokens shorter than 3 characters', () => {
      // "in", "on", "or" are < 3 chars and should be ignored
      const result = interpretTheme('in on or tech automation');
      expect(result.pillars).toContain('tech');
      // No extra phantom pillars from short tokens
      expect(result.pillars.length).toBe(1);
    });
  });

  describe('weight bias', () => {
    it('should assign higher weight bias for pillars with more keyword matches', () => {
      // tech gets 3 hits, magic gets 1 hit → tech should have higher weight bias
      const result = interpretTheme('tech automation machine magic');
      expect(result.weightBias['tech']).toBeGreaterThan(result.weightBias['magic']);
    });

    it('should cap weight bias at 1.0', () => {
      // Many tech keywords → would exceed 1.0 without capping
      const result = interpretTheme('tech automation machine factory industrial engineering');
      expect(result.weightBias['tech']).toBeLessThanOrEqual(1.0);
    });
  });
});
