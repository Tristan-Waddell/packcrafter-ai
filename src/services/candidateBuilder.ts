/**
 * Candidate Builder
 *
 * Builds a pool of mod candidates from Modrinth based on theme and slot requirements.
 * Generates 10-20 diverse queries and collects 120-180 candidates.
 */

import {
  CandidateSummary,
  CandidatePool,
  ModLoader,
  ModrinthSearchHit,
  ModrinthVersion,
} from '../types';
import {
  searchProjects,
  getCompatibleVersion,
  deriveSide,
} from './modrinthClient';
import { slotDefinitions, matchSlotByKeywords } from '../config/slots';
import { defaultPipelineConfig, featureRichKeywords } from '../config/pipeline';
import { extractThemeKeywords, scoreCandidate, ScoredCandidate, ScoringContext } from './scoring';

const config = defaultPipelineConfig.candidatePool;
const MAX_TOTAL_CANDIDATES = config.maxCount;
const TARGET_CANDIDATES = config.targetCount;
const MAX_PER_SLOT = 25;
const MAX_DESCRIPTION_LENGTH = 350;

interface SignalPattern {
  signal: string;
  patterns: string[];
}

const SIGNAL_PATTERNS: SignalPattern[] = [
  { signal: 'performance', patterns: ['optimization', 'performance', 'fps', 'lag', 'sodium', 'lithium'] },
  { signal: 'magic', patterns: ['magic', 'spell', 'wizard', 'mana', 'arcane', 'enchant', 'ritual', 'sorcery'] },
  { signal: 'tech', patterns: ['tech', 'machine', 'automation', 'energy', 'power', 'industrial', 'factory'] },
  { signal: 'worldgen', patterns: ['worldgen', 'biome', 'terrain', 'generation', 'world', 'dimension', 'cave'] },
  { signal: 'qol', patterns: ['qol', 'quality', 'convenience', 'utility', 'tweak', 'improvement'] },
  { signal: 'ui', patterns: ['ui', 'interface', 'hud', 'menu', 'gui', 'screen'] },
  { signal: 'map', patterns: ['map', 'minimap', 'waypoint', 'journey', 'xaero', 'navigation'] },
  { signal: 'storage', patterns: ['storage', 'chest', 'inventory', 'backpack', 'drawer', 'container'] },
  { signal: 'building', patterns: ['building', 'decoration', 'furniture', 'blocks', 'aesthetic', 'decor'] },
  { signal: 'adventure', patterns: ['adventure', 'dungeon', 'structure', 'exploration', 'loot', 'treasure'] },
  { signal: 'mobs', patterns: ['mob', 'creature', 'monster', 'boss', 'entity', 'animal', 'hostile'] },
  { signal: 'food', patterns: ['food', 'farming', 'cooking', 'crop', 'agriculture', 'harvest'] },
  { signal: 'library', patterns: ['library', 'api', 'core', 'framework', 'lib'] },
  { signal: 'combat', patterns: ['combat', 'weapon', 'sword', 'bow', 'armor', 'battle', 'fight'] },
  { signal: 'progression', patterns: ['skill', 'level', 'progression', 'rpg', 'quest', 'ability'] },
  { signal: 'transport', patterns: ['transport', 'vehicle', 'train', 'boat', 'flight', 'teleport'] },
];

function extractSignals(project: ModrinthSearchHit): string[] {
  const text = [
    project.title,
    project.description,
    ...project.categories,
  ]
    .join(' ')
    .toLowerCase();

  const signals: string[] = [];

  for (const { signal, patterns } of SIGNAL_PATTERNS) {
    if (patterns.some((p) => text.includes(p))) {
      signals.push(signal);
    }
  }

  return signals;
}

function truncateDescription(description: string): string {
  if (description.length <= MAX_DESCRIPTION_LENGTH) {
    return description;
  }
  return description.slice(0, MAX_DESCRIPTION_LENGTH - 3) + '...';
}

/**
 * Generate expanded theme queries (10-20 queries)
 */
function generateThemeQueries(theme: string): string[] {
  const words = theme.toLowerCase().split(/\s+/).filter(Boolean);
  const queries: string[] = [];

  // 1. Full theme as query
  queries.push(theme);

  // 2. Individual significant words
  for (const word of words) {
    if (word.length >= 4 && !['with', 'the', 'and', 'for', 'that', 'this'].includes(word)) {
      queries.push(word);
    }
  }

  // 3. Theme-based expansions with synonyms
  const themeExpansions: Record<string, string[]> = {
    magic: ['arcane', 'wizard', 'spell', 'enchantment', 'mystical', 'mana', 'sorcery', 'ritual', 'occult'],
    tech: ['technology', 'industrial', 'machinery', 'automation', 'factory', 'power', 'energy', 'mechanical', 'engineer'],
    adventure: ['exploration', 'dungeon', 'quest', 'rpg', 'combat', 'loot', 'treasure', 'journey', 'hero'],
    medieval: ['castle', 'knight', 'kingdom', 'fortress', 'village', 'sword', 'shield', 'armor'],
    fantasy: ['magic', 'dragon', 'mythical', 'legendary', 'enchanted', 'fairy', 'realm', 'creature'],
    survival: ['hardcore', 'difficulty', 'realistic', 'challenge', 'hunger', 'temperature', 'thirst'],
    building: ['creative', 'decoration', 'architecture', 'blocks', 'design', 'aesthetic', 'furniture', 'chisel'],
    nature: ['biome', 'wildlife', 'environment', 'terrain', 'ecosystem', 'forest', 'animal', 'plant'],
    horror: ['scary', 'dark', 'nightmare', 'creepy', 'spooky', 'monster', 'haunted', 'undead'],
    space: ['galactic', 'planetary', 'rocket', 'astronaut', 'cosmic', 'alien', 'star', 'moon'],
    steampunk: ['steam', 'clockwork', 'victorian', 'brass', 'gears', 'mechanical', 'airship'],
    ocean: ['underwater', 'aquatic', 'marine', 'ship', 'nautical', 'coral', 'deep', 'submarine'],
    cozy: ['peaceful', 'relaxing', 'cottage', 'farming', 'simple', 'calm', 'wholesome', 'comfort'],
    farming: ['agriculture', 'crop', 'harvest', 'garden', 'plant', 'food', 'cooking', 'brewery'],
    exploration: ['discover', 'travel', 'journey', 'biome', 'worldgen', 'terrain', 'adventure'],
    dragon: ['mythical', 'creature', 'boss', 'fire', 'scale', 'wing', 'legendary'],
    village: ['villager', 'town', 'settlement', 'npc', 'trade', 'community'],
    dungeon: ['structure', 'loot', 'boss', 'treasure', 'underground', 'maze', 'ruins'],
    rpg: ['quest', 'skill', 'level', 'class', 'ability', 'progression', 'combat'],
  };

  for (const word of words) {
    if (themeExpansions[word]) {
      queries.push(...themeExpansions[word].slice(0, 5));
    }
  }

  // 4. Feature-rich intent queries
  const intentQueries = [
    'overhaul',
    'expansion',
    'content',
    'adds new',
    'complete',
  ];

  // Add intent queries combined with theme words
  for (const word of words.slice(0, 2)) {
    if (word.length >= 4) {
      for (const intent of intentQueries.slice(0, 2)) {
        queries.push(`${word} ${intent}`);
      }
    }
  }

  return [...new Set(queries)].slice(0, 20);
}

/**
 * Generate slot-specific queries
 */
function generateSlotQueries(): string[] {
  const queries: string[] = [];

  // Take top 3 keywords from each slot
  for (const slot of slotDefinitions) {
    queries.push(...slot.keywords.slice(0, 3));
  }

  // Add general content queries
  const contentQueries = [
    'worldgen biome',
    'new mobs',
    'structures ruins',
    'dungeon loot',
    'magic spells',
    'tech automation',
    'storage inventory',
    'decoration blocks',
    'farming food',
    'combat weapons',
    'quality of life',
    'performance optimization',
  ];

  queries.push(...contentQueries);

  return [...new Set(queries)];
}

/**
 * Search and collect candidates with expanded queries
 */
async function searchAndCollect(
  queries: string[],
  mcVersion: string,
  loader: ModLoader
): Promise<Map<string, { project: ModrinthSearchHit; version: ModrinthVersion }>> {
  const collected = new Map<string, { project: ModrinthSearchHit; version: ModrinthVersion }>();

  console.log(`[CandidateBuilder] Executing ${queries.length} queries...`);

  for (const query of queries) {
    if (collected.size >= MAX_TOTAL_CANDIDATES) break;

    try {
      const results = await searchProjects(query, mcVersion, loader, config.resultsPerQuery);

      for (const project of results.hits) {
        if (collected.size >= MAX_TOTAL_CANDIDATES) break;
        if (collected.has(project.project_id)) continue;

        // Skip modpacks, only want mods
        if (project.project_type !== 'mod') continue;

        // Check for compatible version
        try {
          const version = await getCompatibleVersion(project.project_id, mcVersion, loader);
          if (!version) continue;

          collected.set(project.project_id, { project, version });
        } catch (versionError) {
          // Skip mods that fail version lookup
          continue;
        }
      }
    } catch (error) {
      console.error(`[CandidateBuilder] Error searching for "${query}":`, error);
    }
  }

  return collected;
}

function countRequiredDeps(version: ModrinthVersion): number {
  return version.dependencies.filter((d) => d.dependency_type === 'required').length;
}

function countOptionalDeps(version: ModrinthVersion): number {
  return version.dependencies.filter((d) =>
    d.dependency_type === 'optional' || d.dependency_type === 'embedded'
  ).length;
}

function projectToCandidate(
  project: ModrinthSearchHit,
  version: ModrinthVersion
): CandidateSummary {
  return {
    id: project.project_id,
    slug: project.slug,
    title: project.title,
    categories: project.categories,
    description: truncateDescription(project.description),
    downloads: project.downloads,
    follows: project.follows,
    updatedAt: project.date_modified,
    side: deriveSide(project.client_side, project.server_side),
    requiredDepsCount: countRequiredDeps(version),
    signals: extractSignals(project),
  };
}

function groupBySlot(
  candidates: CandidateSummary[]
): Record<string, CandidateSummary[]> {
  const bySlot: Record<string, CandidateSummary[]> = {};

  // Initialize all slots
  for (const slot of slotDefinitions) {
    bySlot[slot.id] = [];
  }

  for (const candidate of candidates) {
    const matchedSlots = matchSlotByKeywords(
      candidate.categories,
      candidate.description
    );

    if (matchedSlots.length === 0) {
      // Default to theme_core_content if no specific slot match
      matchedSlots.push('theme_core_content');
    }

    for (const slotId of matchedSlots) {
      if (bySlot[slotId] && bySlot[slotId].length < MAX_PER_SLOT) {
        bySlot[slotId].push(candidate);
      }
    }
  }

  return bySlot;
}

/**
 * Build the candidate pool with expanded queries
 */
export async function buildCandidatePool(
  theme: string,
  mcVersion: string,
  loader: ModLoader
): Promise<CandidatePool> {
  console.log(`[CandidateBuilder] Building pool for theme: "${theme}", MC ${mcVersion}, ${loader}`);
  console.log(`[CandidateBuilder] Target: ${TARGET_CANDIDATES} candidates, max: ${MAX_TOTAL_CANDIDATES}`);

  // Generate expanded queries
  const themeQueries = generateThemeQueries(theme);
  const slotQueries = generateSlotQueries();
  const allQueries = [...new Set([...themeQueries, ...slotQueries])];

  console.log(`[CandidateBuilder] Generated ${allQueries.length} queries`);
  console.log(`[CandidateBuilder] Theme queries: ${themeQueries.slice(0, 5).join(', ')}...`);

  // Search and collect candidates
  const collected = await searchAndCollect(allQueries, mcVersion, loader);
  console.log(`[CandidateBuilder] Collected ${collected.size} unique candidates`);

  // Convert to CandidateSummary
  const candidates: CandidateSummary[] = [];
  for (const { project, version } of collected.values()) {
    candidates.push(projectToCandidate(project, version));
  }

  // Score candidates for initial ranking
  const themeKeywords = extractThemeKeywords(theme);
  const scoringContext: ScoringContext = {
    theme,
    themeKeywords,
    selectedSlugs: new Set(),
    weights: defaultPipelineConfig.scoring,
  };

  const scored = candidates.map((c) => scoreCandidate(c, scoringContext));

  // Sort by score
  scored.sort((a, b) => b.scores.total - a.scores.total);

  // Convert back to CandidateSummary (strip scoring info for LLM)
  const rankedCandidates: CandidateSummary[] = scored.map((sc) => ({
    id: sc.id,
    slug: sc.slug,
    title: sc.title,
    categories: sc.categories,
    description: sc.description,
    downloads: sc.downloads,
    follows: sc.follows,
    updatedAt: sc.updatedAt,
    side: sc.side,
    requiredDepsCount: sc.requiredDepsCount,
    signals: sc.signals,
  }));

  // Group by slot
  const bySlot = groupBySlot(rankedCandidates);

  // Log slot distribution
  console.log('[CandidateBuilder] Slot distribution:');
  for (const [slotId, slotCandidates] of Object.entries(bySlot)) {
    if (slotCandidates.length > 0) {
      console.log(`  ${slotId}: ${slotCandidates.length} candidates`);
    }
  }

  return {
    candidates: rankedCandidates,
    bySlot,
    metadata: {
      mcVersion,
      loader,
      theme,
      totalCandidates: rankedCandidates.length,
      fetchedAt: new Date().toISOString(),
    },
  };
}

/**
 * Get expanded candidate pool with scoring info (for debugging/reports)
 */
export async function buildScoredCandidatePool(
  theme: string,
  mcVersion: string,
  loader: ModLoader
): Promise<{
  pool: CandidatePool;
  scored: ScoredCandidate[];
}> {
  const pool = await buildCandidatePool(theme, mcVersion, loader);

  const themeKeywords = extractThemeKeywords(theme);
  const scoringContext: ScoringContext = {
    theme,
    themeKeywords,
    selectedSlugs: new Set(),
    weights: defaultPipelineConfig.scoring,
  };

  const scored = pool.candidates.map((c) => scoreCandidate(c, scoringContext));
  scored.sort((a, b) => b.scores.total - a.scores.total);

  return { pool, scored };
}
