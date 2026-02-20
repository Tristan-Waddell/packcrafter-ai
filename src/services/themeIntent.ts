import Anthropic from '@anthropic-ai/sdk';
import { ThemeIntentProfile } from '../types';
import { env } from '../env';

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'with',
  'for',
  'to',
  'of',
  'in',
  'on',
  'pack',
  'modpack',
  'minecraft',
]);

const PILLAR_KEYWORDS: Record<string, string[]> = {
  tech: ['tech', 'automation', 'machine', 'factory', 'industrial', 'engineering'],
  magic: ['magic', 'wizard', 'arcane', 'spell', 'sorcery', 'mana'],
  exploration: ['exploration', 'adventure', 'dungeon', 'biome', 'travel', 'journey'],
  performance: ['performance', 'fps', 'optimization', 'lag', 'smooth'],
  building: ['building', 'decor', 'decoration', 'architecture', 'furniture'],
  survival: ['survival', 'hardcore', 'challenge', 'realism', 'difficulty'],
  farming: ['farming', 'agriculture', 'crop', 'harvest', 'food'],
  combat: ['combat', 'weapon', 'battle', 'armor', 'boss'],
};

function normalizeTheme(theme: string): string[] {
  return theme
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

export async function cleanThemeInput(rawTheme: string): Promise<string> {
  try {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 60,
      messages: [
        {
          role: 'user',
          content: `Extract only the core content/theme keywords from this Minecraft modpack request. Remove all filler phrases ("I want", "can you make", "please", "a modpack with", "generate me", "create", "that has", etc.) and fix obvious typos. Return only the relevant theme words as a short space-separated string with no punctuation.\n\nInput: ${rawTheme}`,
        },
      ],
    });
    const cleaned = (message.content[0] as { text: string }).text.trim();
    return cleaned.length >= 3 ? cleaned : rawTheme;
  } catch {
    // Never fail the pipeline over a cleanup step
    return rawTheme;
  }
}

export function interpretTheme(theme: string): ThemeIntentProfile {
  const tokens = normalizeTheme(theme);
  const pillarScores = new Map<string, number>();

  for (const [pillar, keywords] of Object.entries(PILLAR_KEYWORDS)) {
    let score = 0;
    for (const token of tokens) {
      if (keywords.includes(token)) score += 1;
    }
    if (score > 0) pillarScores.set(pillar, score);
  }

  const ranked = [...pillarScores.entries()].sort((a, b) => b[1] - a[1]);
  const pillars = ranked.slice(0, 2).map(([pillar]) => pillar);
  const secondary = ranked.slice(2, 5).map(([pillar]) => pillar);

  // Fallback if theme is too generic.
  const fallbackPillar = pillars.length > 0 ? pillars : ['exploration'];

  const weightBias: Record<string, number> = {};
  for (const [pillar, score] of ranked) {
    const normalized = Math.min(1, 0.5 + score * 0.2);
    weightBias[pillar] = normalized;
  }
  for (const pillar of fallbackPillar) {
    if (!weightBias[pillar]) weightBias[pillar] = 0.7;
  }

  const banned = tokens
    .filter((t) => t.startsWith('no'))
    .map((token) => token.slice(2))
    .filter(Boolean);

  return {
    pillars: unique(fallbackPillar),
    secondary: unique(secondary),
    banned: unique(banned),
    weightBias,
  };
}
