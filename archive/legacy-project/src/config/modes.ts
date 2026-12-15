import type { ModLoader } from '../types';

export interface ModeConfig {
  candidatePool: {
    targetCount: number;
    maxCount: number;
    queriesPerTheme: number;
    resultsPerQuery: number;
    minDownloads: number;
  };
  selection: {
    targetPrimaryMods: number;
    minPrimaryMods: number;
    maxPrimaryMods: number;
    primaryRatio: number;
  };
  dependencyPolicy: {
    includeOptional: boolean;
    includeRecommended: boolean;
    maxOptionalPerMod: number;
    maxTotalOptionalDeps: number;
    allowBetaVersions: boolean;
    allowAlphaVersions: boolean;
  };
  quality: {
    enforceAllowlist: boolean;
    disallowAddonKeywords: boolean;
    allowServerOnly: boolean;
    maxConflicts: number;
  };
}

export const DEFAULT_CONFIG: ModeConfig = {
  candidatePool: {
    targetCount: 60,
    maxCount: 100,
    queriesPerTheme: 5,
    resultsPerQuery: 10,
    minDownloads: 100_000,
  },
  selection: {
    targetPrimaryMods: 22,
    minPrimaryMods: 16,
    maxPrimaryMods: 30,
    primaryRatio: 0.4,
  },
  dependencyPolicy: {
    includeOptional: false,
    includeRecommended: false,
    maxOptionalPerMod: 0,
    maxTotalOptionalDeps: 0,
    allowBetaVersions: false,
    allowAlphaVersions: false,
  },
  quality: {
    enforceAllowlist: false,
    disallowAddonKeywords: true,
    allowServerOnly: false,
    maxConflicts: 0,
  },
};

export function isClientOnlyAllowed(_loader: ModLoader): boolean {
  return true;
}
