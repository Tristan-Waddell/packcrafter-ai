// Modrinth API Types

export type ModLoader = 'fabric' | 'forge';
export type ModSide = 'client' | 'server' | 'both';
export type CatalogSource = 'modrinth' | 'curseforge';

export interface ModrinthProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  client_side: 'required' | 'optional' | 'unsupported';
  server_side: 'required' | 'optional' | 'unsupported';
  downloads: number;
  followers: number;
  updated: string;
  project_type: 'mod' | 'modpack' | 'resourcepack' | 'shader';
  icon_url?: string;
}

// Search API returns different structure than project API
export interface ModrinthSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  client_side: 'required' | 'optional' | 'unsupported';
  server_side: 'required' | 'optional' | 'unsupported';
  downloads: number;
  follows: number; // Note: 'follows' not 'followers' in search results
  date_modified: string; // Note: different field name
  project_type: 'mod' | 'modpack' | 'resourcepack' | 'shader';
  icon_url?: string;
  latest_version?: string; // Version ID of the best matching version for current filters
}

export interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  files: ModrinthFile[];
  dependencies: ModrinthDependency[];
  date_published: string;
}

export interface ModrinthFile {
  hashes: {
    sha1: string;
    sha512: string;
  };
  url: string;
  filename: string;
  primary: boolean;
  size: number;
}

export interface ModrinthDependency {
  project_id: string | null;
  version_id: string | null;
  file_name: string | null;
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded';
}

export interface ModrinthSearchResult {
  hits: ModrinthSearchHit[];
  offset: number;
  limit: number;
  total_hits: number;
}

// Candidate Types (for LLM consumption)

export interface CandidateSummary {
  id: string;
  slug: string;
  title: string;
  categories: string[];
  description: string; // Truncated to 350 chars
  downloads: number;
  follows: number;
  updatedAt: string;
  side: ModSide;
  requiredDepsCount: number;
  signals: string[]; // Heuristic tags: "performance", "magic", "tech", etc.
}

export interface CandidatePool {
  candidates: CandidateSummary[];
  bySlot: Record<string, CandidateSummary[]>;
  metadata: {
    mcVersion: string;
    loader: ModLoader;
    theme: string;
    totalCandidates: number;
    fetchedAt: string;
  };
}

// Slot Configuration Types

export interface SlotDefinition {
  id: string;
  name: string;
  required: boolean;
  keywords: string[];
  description: string;
  maxPicks: number;
}

export interface SlotConfig {
  slots: SlotDefinition[];
}

// Baseline Configuration Types

export interface BaselineEntry {
  slug: string;
  projectId?: string;
  required: boolean;
  reason: string;
}

export interface BaselineConfig {
  fabric: Record<string, BaselineEntry[]>;
  forge: Record<string, BaselineEntry[]>;
}

// LLM Selection Types

export interface SlotPick {
  pick: string; // Project ID
  alternates: string[]; // Alternate project IDs
  why: string;
}

export interface AvoidEntry {
  id: string;
  reason: string;
}

export interface LLMSelectionResult {
  slots: Record<string, SlotPick>;
  global_notes: string[];
  avoid: AvoidEntry[];
}

export interface SelectionExclusion {
  slug: string;
  id?: string;
  slot?: string;
  reason: string;
  stage: 'precheck' | 'validation' | 'conflict' | 'dependency';
}

export interface SelectionSubstitution {
  slot: string;
  from: string;
  to: string;
  reason: string;
}

export interface SelectionReport {
  targetPrimaryMods: number;
  initialPicks: number;
  finalPicks: number;
  usedLlm: boolean;
  usedFallback: boolean;
  exclusions: SelectionExclusion[];
  substitutions: SelectionSubstitution[];
  riskFlags: string[];
}

// Pack Builder Types

export interface ResolvedMod {
  projectId: string;
  versionId: string;
  slug: string;
  title: string;
  file: {
    url: string;
    filename: string;
    sha512: string;
    size: number;
  };
  slot: string;
  isBaseline: boolean;
  isDependency: boolean;
}

export interface PackManifest {
  formatVersion: 1;
  game: 'minecraft';
  versionId: string;
  name: string;
  summary?: string;
  files: PackFile[];
  dependencies: {
    minecraft: string;
    'fabric-loader'?: string;
    forge?: string;
    'quilt-loader'?: string;
    neoforge?: string;
  };
}

export interface PackFile {
  path: string;
  hashes: {
    sha512?: string;
    sha1?: string;
  };
  env?: {
    client: 'required' | 'optional' | 'unsupported';
    server: 'required' | 'optional' | 'unsupported';
  };
  downloads: string[];
  fileSize: number;
}

export interface PackReport {
  packName: string;
  theme: string;
  mcVersion: string;
  loader: ModLoader;
  generatedAt: string;
  mods: ResolvedMod[];
  llmSelection: LLMSelectionResult;
  conflicts: ConflictEntry[];
  warnings: string[];
  selectionReport?: SelectionReport;
}

export interface ThemeIntentProfile {
  pillars: string[];
  secondary: string[];
  banned: string[];
  weightBias: Record<string, number>;
}

export interface CatalogDependency {
  source: CatalogSource;
  projectId: string;
  dependencyType: 'required' | 'optional' | 'incompatible' | 'embedded';
}

export interface CatalogFile {
  url: string;
  filename: string;
  size: number;
  hashes: {
    sha512?: string;
    sha1?: string;
  };
}

export interface CatalogMod {
  source: CatalogSource;
  id: string;
  projectId: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  downloads: number;
  updatedAt: string;
  loaders: ModLoader[];
  gameVersions: string[];
  side: ModSide;
  dependencies: CatalogDependency[];
  file: CatalogFile | null;
}

export interface DependencyGraph {
  nodes: Record<string, CatalogMod>;
  edges: Array<{
    from: string;
    to: string;
    dependencyType: CatalogDependency['dependencyType'];
  }>;
}

export interface SolverState {
  selected: Map<string, CatalogMod>;
  rejected: Set<string>;
  dependencyGraph: DependencyGraph;
  reasons: Record<string, string[]>;
}

export interface ConflictEntry {
  modA: string;
  modB: string;
  resolution: string;
}

export interface CrashPreventionReport {
  packName: string;
  theme: string;
  mcVersion: string;
  loader: ModLoader;
  generatedAt: string;
  selectedMods: Array<{
    slug: string;
    projectId: string;
    versionId: string;
    dependencyType: string;
    slot: string;
    isBaseline: boolean;
  }>;
  dependencyGraph: {
    edges: Array<{
      parentProjectId: string;
      parentVersionId: string;
      parentSlug: string;
      depProjectId: string;
      depType: string;
      resolved: boolean;
      failureReason?: string;
    }>;
  };
  excludedMods: SelectionExclusion[];
  substitutions: SelectionSubstitution[];
  riskFlags: string[];
  validation: {
    passed: boolean;
    errors: string[];
  };
}

// API Types

export interface GeneratePackRequest {
  theme: string;
  mcVersion: string;
  loader: ModLoader;
}

export interface GeneratePackResponse {
  success: boolean;
  packName: string;
  downloadUrl?: string;
  jobId?: string;
  report?: PackReport;
  metadata?: {
    candidatesFound: number;
    modsSelected: number;
    conflictsDetected: number;
    generationTimeMs: number;
    usedFallbackSelection: boolean;
  };
  error?: string;
  details?: unknown[];
}

// Re-export Job type from Supabase module
export type { Job } from '../lib/supabase';
