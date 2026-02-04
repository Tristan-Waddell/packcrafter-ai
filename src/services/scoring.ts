/**
 * Mod Candidate Scoring System
 *
 * Provides weighted scoring for mod candidates based on:
 * - Theme relevance (keyword matches)
 * - Category matches
 * - Popularity (downloads, followers)
 * - Recency (recent updates)
 * - Feature richness (content-heavy mods)
 * - Stability (non-alpha/beta versions)
 */

import { CandidateSummary } from '../types';
import { defaultPipelineConfig, featureRichKeywords, knownConflicts } from '../config/pipeline';

export interface ScoredCandidate extends CandidateSummary {
  scores: {
    themeRelevance: number;
    categoryMatch: number;
    downloads: number;
    recency: number;
    featureRichness: number;
    stability: number;
    total: number;
  };
  penaltyReasons: string[];
}

export interface ScoringContext {
  theme: string;
  themeKeywords: string[];
  selectedSlugs: Set<string>; // Already selected mods (for conflict detection)
  weights: typeof defaultPipelineConfig.scoring;
}

/**
 * Extract keywords from theme string
 */
export function extractThemeKeywords(theme: string): string[] {
  const words = theme.toLowerCase().split(/\s+/);
  const keywords: string[] = [];

  // Direct words (filter common words)
  const stopWords = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'with', 'for', 'in', 'on', 'to', 'of', 'as']);
  for (const word of words) {
    if (word.length >= 3 && !stopWords.has(word)) {
      keywords.push(word);
    }
  }

  // Theme expansion synonyms
  const expansions: Record<string, string[]> = {
    magic: ['arcane', 'wizard', 'spell', 'enchant', 'mystical', 'mana', 'sorcery', 'occult', 'ritual'],
    tech: ['technology', 'industrial', 'machine', 'automation', 'factory', 'power', 'energy', 'mechanical'],
    adventure: ['exploration', 'dungeon', 'quest', 'rpg', 'combat', 'loot', 'treasure', 'journey'],
    medieval: ['castle', 'knight', 'kingdom', 'fortress', 'village', 'medieval', 'sword', 'shield'],
    fantasy: ['dragon', 'mythical', 'legendary', 'enchanted', 'fairy', 'magical', 'realm'],
    survival: ['hardcore', 'difficulty', 'realistic', 'challenge', 'hunger', 'thirst', 'temperature'],
    building: ['creative', 'decoration', 'architecture', 'blocks', 'design', 'aesthetic', 'furniture'],
    nature: ['biome', 'wildlife', 'environment', 'terrain', 'ecosystem', 'forest', 'ocean'],
    horror: ['scary', 'dark', 'nightmare', 'creepy', 'spooky', 'monster', 'haunted'],
    space: ['galactic', 'planetary', 'rocket', 'astronaut', 'cosmic', 'alien', 'star'],
    cozy: ['peaceful', 'relaxing', 'cottage', 'farming', 'simple', 'calm', 'wholesome'],
    farming: ['agriculture', 'crop', 'harvest', 'garden', 'plant', 'food', 'cooking'],
    exploration: ['discover', 'travel', 'journey', 'biome', 'worldgen', 'terrain', 'cave'],
    ocean: ['underwater', 'aquatic', 'marine', 'ship', 'nautical', 'deep', 'coral'],
  };

  for (const word of words) {
    if (expansions[word]) {
      keywords.push(...expansions[word]);
    }
  }

  return [...new Set(keywords)];
}

/**
 * Calculate theme relevance score (0-1)
 */
function scoreThemeRelevance(candidate: CandidateSummary, themeKeywords: string[]): number {
  if (themeKeywords.length === 0) return 0.5;

  const text = [candidate.title, candidate.description, ...candidate.categories]
    .join(' ')
    .toLowerCase();

  let matches = 0;
  for (const keyword of themeKeywords) {
    if (text.includes(keyword)) {
      matches++;
    }
  }

  // Normalize to 0-1 (cap at 5 matches for full score)
  return Math.min(1, matches / 5);
}

/**
 * Calculate category match score (0-1)
 */
function scoreCategoryMatch(candidate: CandidateSummary, themeKeywords: string[]): number {
  const categories = candidate.categories.map((c) => c.toLowerCase());

  let matches = 0;
  for (const keyword of themeKeywords) {
    if (categories.some((cat) => cat.includes(keyword))) {
      matches++;
    }
  }

  // Also check for content-heavy categories
  const contentCategories = ['adventure', 'magic', 'technology', 'worldgen', 'mobs', 'decoration'];
  for (const cat of categories) {
    if (contentCategories.some((cc) => cat.includes(cc))) {
      matches += 0.5;
    }
  }

  return Math.min(1, matches / 3);
}

/**
 * Calculate download score (0-1, log-scaled)
 */
function scoreDownloads(candidate: CandidateSummary): number {
  // Log scale: 1M+ downloads = 1.0, 1K = 0.5, <100 = 0.1
  const downloads = candidate.downloads;
  if (downloads >= 1_000_000) return 1.0;
  if (downloads >= 100_000) return 0.9;
  if (downloads >= 10_000) return 0.7;
  if (downloads >= 1_000) return 0.5;
  if (downloads >= 100) return 0.3;
  return 0.1;
}

/**
 * Calculate recency score (0-1)
 */
function scoreRecency(candidate: CandidateSummary): number {
  const updatedAt = new Date(candidate.updatedAt);
  const now = new Date();
  const daysSinceUpdate = (now.getTime() - updatedAt.getTime()) / (1000 * 60 * 60 * 24);

  if (daysSinceUpdate <= 30) return 1.0;    // Updated in last month
  if (daysSinceUpdate <= 90) return 0.9;    // Last 3 months
  if (daysSinceUpdate <= 180) return 0.7;   // Last 6 months
  if (daysSinceUpdate <= 365) return 0.5;   // Last year
  if (daysSinceUpdate <= 730) return 0.3;   // Last 2 years
  return 0.1;
}

/**
 * Calculate feature richness score (0-1)
 */
function scoreFeatureRichness(candidate: CandidateSummary): number {
  const text = [candidate.title, candidate.description].join(' ').toLowerCase();

  let score = 0;

  // Check for feature-rich keywords
  for (const keyword of featureRichKeywords) {
    if (text.includes(keyword)) {
      score += 0.15;
    }
  }

  // Bonus for content-heavy signals
  const contentSignals = ['worldgen', 'adventure', 'mobs', 'building', 'magic', 'tech'];
  for (const signal of candidate.signals) {
    if (contentSignals.includes(signal)) {
      score += 0.1;
    }
  }

  // Slight bonus for longer descriptions (more features to describe)
  if (candidate.description.length > 200) {
    score += 0.1;
  }

  return Math.min(1, score);
}

/**
 * Calculate stability score (0-1)
 */
function scoreStability(candidate: CandidateSummary): number {
  const title = candidate.title.toLowerCase();
  const desc = candidate.description.toLowerCase();
  const text = title + ' ' + desc;

  // Penalties for unstable markers
  if (text.includes('alpha') || text.includes('wip') || text.includes('work in progress')) {
    return 0.3;
  }
  if (text.includes('beta') || text.includes('experimental')) {
    return 0.5;
  }
  if (text.includes('early access') || text.includes('preview')) {
    return 0.6;
  }

  // Bonus indicators
  let score = 0.7;
  if (candidate.downloads > 100_000) score += 0.15;
  if (candidate.follows > 1000) score += 0.1;

  return Math.min(1, score);
}

/**
 * Check for conflicts with already selected mods
 */
function checkConflicts(candidate: CandidateSummary, selectedSlugs: Set<string>): string[] {
  const conflicts: string[] = [];
  const slug = candidate.slug.toLowerCase();

  // Check known conflicts
  const conflictingWith = knownConflicts[slug];
  if (conflictingWith) {
    for (const conflict of conflictingWith) {
      if (selectedSlugs.has(conflict)) {
        conflicts.push(`Conflicts with already selected: ${conflict}`);
      }
    }
  }

  // Check reverse conflicts
  for (const [modSlug, conflictList] of Object.entries(knownConflicts)) {
    if (selectedSlugs.has(modSlug) && conflictList.includes(slug)) {
      conflicts.push(`Conflicts with already selected: ${modSlug}`);
    }
  }

  return conflicts;
}

/**
 * Score a single candidate
 */
export function scoreCandidate(
  candidate: CandidateSummary,
  context: ScoringContext
): ScoredCandidate {
  const scores = {
    themeRelevance: scoreThemeRelevance(candidate, context.themeKeywords),
    categoryMatch: scoreCategoryMatch(candidate, context.themeKeywords),
    downloads: scoreDownloads(candidate),
    recency: scoreRecency(candidate),
    featureRichness: scoreFeatureRichness(candidate),
    stability: scoreStability(candidate),
    total: 0,
  };

  // Calculate weighted total
  const weights = context.weights;
  scores.total =
    scores.themeRelevance * weights.themeRelevance +
    scores.categoryMatch * weights.categoryMatch +
    scores.downloads * weights.downloads +
    scores.recency * weights.recency +
    scores.featureRichness * weights.featureRichness +
    scores.stability * weights.stability;

  // Check for penalties
  const penaltyReasons: string[] = [];

  // Conflict check
  const conflicts = checkConflicts(candidate, context.selectedSlugs);
  if (conflicts.length > 0) {
    scores.total *= 0.1; // Heavy penalty for conflicts
    penaltyReasons.push(...conflicts);
  }

  // Library/API penalty for theme slots (they shouldn't be primary picks)
  if (candidate.signals.includes('library')) {
    scores.total *= 0.5;
    penaltyReasons.push('Library/API mod - better as dependency');
  }

  return {
    ...candidate,
    scores,
    penaltyReasons,
  };
}

/**
 * Score and rank all candidates
 */
export function scoreAndRankCandidates(
  candidates: CandidateSummary[],
  context: ScoringContext
): ScoredCandidate[] {
  const scored = candidates.map((c) => scoreCandidate(c, context));

  // Sort by total score descending
  scored.sort((a, b) => b.scores.total - a.scores.total);

  return scored;
}

/**
 * Select top candidates per slot with diversity
 */
export function selectTopCandidatesPerSlot(
  candidatesBySlot: Record<string, ScoredCandidate[]>,
  maxPerSlot: number
): Record<string, ScoredCandidate[]> {
  const selected: Record<string, ScoredCandidate[]> = {};

  for (const [slotId, candidates] of Object.entries(candidatesBySlot)) {
    // Sort by score
    const sorted = [...candidates].sort((a, b) => b.scores.total - a.scores.total);

    // Take top N, but ensure diversity (no duplicate authors/similar mods)
    const picked: ScoredCandidate[] = [];
    const seenTitles = new Set<string>();

    for (const candidate of sorted) {
      if (picked.length >= maxPerSlot) break;

      // Skip if too similar to already picked
      const titleWords = candidate.title.toLowerCase().split(/\s+/);
      const isDuplicate = titleWords.some((word) =>
        word.length > 4 && seenTitles.has(word)
      );

      if (!isDuplicate) {
        picked.push(candidate);
        titleWords.forEach((w) => {
          if (w.length > 4) seenTitles.add(w);
        });
      }
    }

    selected[slotId] = picked;
  }

  return selected;
}
