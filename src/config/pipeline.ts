/**
 * Pipeline Configuration
 * Tunable knobs for the mod selection pipeline
 */

export interface PipelineConfig {
  // Candidate retrieval
  candidatePool: {
    targetCount: number;       // Target number of candidates
    maxCount: number;          // Hard cap on candidates
    queriesPerTheme: number;   // Number of theme-derived queries
    resultsPerQuery: number;   // Results to fetch per search query
  };

  // Primary mod selection
  selection: {
    targetPrimaryMods: number; // Target primary mods (excluding deps)
    minPrimaryMods: number;    // Minimum acceptable
    maxPrimaryMods: number;    // Hard cap
  };

  // Dependency resolution
  dependencies: {
    includeOptional: boolean;       // Include optional deps by default
    includeRecommended: boolean;    // Include recommended deps
    maxOptionalPerMod: number;      // Cap optional deps per mod
    maxTotalOptionalDeps: number;   // Cap total optional deps in pack
    preferLibraries: boolean;       // Prioritize library/API deps
  };

  // Scoring weights (0-1 scale, will be normalized)
  scoring: {
    themeRelevance: number;    // Weight for theme keyword matches
    categoryMatch: number;     // Weight for category/tag matches
    downloads: number;         // Weight for download count (log-scaled)
    recency: number;           // Weight for recent updates
    featureRichness: number;   // Weight for content-heavy mods
    stability: number;         // Weight for stable/non-alpha versions
  };
}

// Slot-specific target counts
export interface SlotTargets {
  performance_core: { min: number; max: number };
  shaders: { min: number; max: number };
  ui_config: { min: number; max: number };
  recipe_viewer: { min: number; max: number };
  minimap_or_map: { min: number; max: number };
  qol: { min: number; max: number };
  theme_core_content: { min: number; max: number };
  structures_dungeons: { min: number; max: number };
  mobs_bosses: { min: number; max: number };
  storage: { min: number; max: number };
  building_decor: { min: number; max: number };
  farming_food: { min: number; max: number };
  progression_skills: { min: number; max: number };
  transport: { min: number; max: number };
}

// Default configuration
export const defaultPipelineConfig: PipelineConfig = {
  candidatePool: {
    targetCount: 120,
    maxCount: 180,
    queriesPerTheme: 15,
    resultsPerQuery: 30,
  },

  selection: {
    targetPrimaryMods: 40,
    minPrimaryMods: 25,
    maxPrimaryMods: 50,
  },

  dependencies: {
    includeOptional: true,
    includeRecommended: true,
    maxOptionalPerMod: 6,
    maxTotalOptionalDeps: 40,
    preferLibraries: true,
  },

  scoring: {
    themeRelevance: 0.25,
    categoryMatch: 0.20,
    downloads: 0.15,
    recency: 0.15,
    featureRichness: 0.15,
    stability: 0.10,
  },
};

// Default slot targets (will be adjusted by theme)
export const defaultSlotTargets: SlotTargets = {
  performance_core: { min: 4, max: 8 },
  shaders: { min: 1, max: 2 },
  ui_config: { min: 2, max: 4 },
  recipe_viewer: { min: 1, max: 2 },
  minimap_or_map: { min: 1, max: 2 },
  qol: { min: 4, max: 8 },
  theme_core_content: { min: 6, max: 12 },
  structures_dungeons: { min: 3, max: 6 },
  mobs_bosses: { min: 2, max: 5 },
  storage: { min: 2, max: 5 },
  building_decor: { min: 2, max: 6 },
  farming_food: { min: 1, max: 4 },
  progression_skills: { min: 1, max: 3 },
  transport: { min: 1, max: 3 },
};

// Theme-specific slot adjustments
export type ThemeType = 'magic' | 'tech' | 'adventure' | 'building' | 'survival' | 'exploration' | 'default';

export function getSlotTargetsForTheme(themeType: ThemeType): SlotTargets {
  const base = { ...defaultSlotTargets };

  switch (themeType) {
    case 'magic':
      return {
        ...base,
        theme_core_content: { min: 8, max: 15 },
        mobs_bosses: { min: 3, max: 6 },
        structures_dungeons: { min: 4, max: 8 },
      };
    case 'tech':
      return {
        ...base,
        theme_core_content: { min: 8, max: 15 },
        storage: { min: 3, max: 6 },
        transport: { min: 2, max: 5 },
      };
    case 'adventure':
      return {
        ...base,
        structures_dungeons: { min: 5, max: 10 },
        mobs_bosses: { min: 4, max: 8 },
        progression_skills: { min: 2, max: 4 },
      };
    case 'building':
      return {
        ...base,
        building_decor: { min: 6, max: 12 },
        storage: { min: 2, max: 4 },
      };
    case 'survival':
      return {
        ...base,
        farming_food: { min: 3, max: 6 },
        mobs_bosses: { min: 3, max: 6 },
        qol: { min: 3, max: 6 },
      };
    case 'exploration':
      return {
        ...base,
        structures_dungeons: { min: 4, max: 8 },
        minimap_or_map: { min: 1, max: 2 },
        theme_core_content: { min: 6, max: 10 },
      };
    default:
      return base;
  }
}

// Detect theme type from theme string
export function detectThemeType(theme: string): ThemeType {
  const lower = theme.toLowerCase();

  const patterns: [RegExp, ThemeType][] = [
    [/magic|wizard|spell|arcane|mystical|enchant|mana|sorcery/i, 'magic'],
    [/tech|industrial|factory|automation|machine|engineer|power|energy/i, 'tech'],
    [/adventure|dungeon|quest|rpg|combat|hero|loot|exploration/i, 'adventure'],
    [/build|creative|decoration|architect|design|aesthetic|furniture/i, 'building'],
    [/survival|hardcore|realistic|difficult|challenge|hunger/i, 'survival'],
    [/explor|biome|terrain|world|discover|journey|travel/i, 'exploration'],
  ];

  for (const [pattern, type] of patterns) {
    if (pattern.test(lower)) {
      return type;
    }
  }

  return 'default';
}

// Feature-rich keywords that indicate content-heavy mods
export const featureRichKeywords = [
  'overhaul', 'expansion', 'complete', 'adds', 'introduces',
  'new biomes', 'new mobs', 'new structures', 'new dimensions',
  'progression', 'quests', 'skills', 'abilities', 'spells',
  'automation', 'machines', 'technology', 'energy system',
  'dungeons', 'bosses', 'loot', 'artifacts',
  'worldgen', 'terrain', 'generation',
];

// Known conflict pairs (slug -> conflicting slugs)
export const knownConflicts: Record<string, string[]> = {
  'sodium': ['optifine', 'magnesium'],
  'iris': ['optifine', 'oculus'],
  'lithium': ['phosphor'],
  'xaeros-minimap': ['journeymap', 'voxelmap'],
  'journeymap': ['xaeros-minimap', 'voxelmap'],
  'jei': ['rei', 'emi'],
  'rei': ['jei', 'emi'],
  'emi': ['jei', 'rei'],
  'create': ['create-fabric'], // Loader-specific
};

// Mods that are libraries/APIs (prioritize as optional deps)
export const libraryMods = [
  'fabric-api', 'forge-config-api-port', 'architectury-api',
  'cloth-config', 'geckolib', 'patchouli', 'bookshelf',
  'balm', 'moonlight', 'puzzles-lib', 'iceberg',
  'collective', 'kotlin-for-forge', 'fabric-language-kotlin',
  'owo-lib', 'cardinal-components-api', 'trinkets',
];
