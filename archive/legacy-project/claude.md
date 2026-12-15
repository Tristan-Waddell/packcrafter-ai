# Packcrafter.ai — AI-Powered Minecraft Modpack Generator

You are assisting with Packcrafter.ai, a Node backend and React/NextJS frontend project that generates Minecraft modpacks for versions 1.20.1+ using Fabric and Forge.

Your goal is to help refactor, design, and implement the backend modpack generation system according to the following architectural guidelines.

---

## Project Summary

Packcrafter.ai must:
- Accept inputs: theme, Minecraft version (1.20.1+), modloader (fabric/forge), desired total mod count including dependencies.
- Build a `.mrpack` output (Modrinth modpack format) containing a `modrinth.index.json` manifest and zipped files.
- Automatically resolve dependencies and include all required artifacts.
- If dependencies for a mod are missing or incompatible, replace or remove that mod.
- Support mod sources from both Modrinth and CurseForge.
- Default to Java 21 for Minecraft launcher settings.
- Use a Node backend (TypeScript) and output results via a job processing system.

---

## Generation Architecture

Generate modpacks with a **deterministic pipeline:**

### Step 1 – Theme Interpretation
- Use the LLM only to interpret the theme into a structured *intent profile*:
  - Pillars (primary themes)
  - Secondary themes
  - Banned categories
  - Weight biases

**Example output:**
```json
{
  "pillars": ["tech", "automation"],
  "secondary": ["exploration"],
  "banned": [],
  "weightBias": { "tech": 0.9, "exploration": 0.6 }
}
```

**IMPORTANT:** LLM should **not choose mod lists directly.**

**Implementation:** `src/services/themeIntent.ts`

---

### Step 2 – Candidate Pool Builder
- Query available mods from both **Modrinth** and **CurseForge** filtered by:
  - loader
  - game version
  - project type "mod"
- Normalize both sources into a unified `CatalogMod` model
- Collect metadata including dependencies and file URLs/hashes.

**Implementation:** `src/services/catalogBuilder.ts`

---

### Step 3 – Scoring
- Score candidates by:
  - Semantic similarity to theme intent
  - Popularity (downloads, recency)
  - Compatibility confidence
  - Category relevance
- Produce a sorted ranked list.

**Implementation:** `src/services/deterministicScoring.ts`

---

### Step 4 – Constraint Solver
- Iteratively add top-scoring candidate mods
- For each:
  - Recursively resolve all required dependencies
  - If a required dependency is unavailable for the target version/loader, **reject the mod**
  - If conflicts arise, **reject or replace**
- Maintain a **target range** for total mods including dependencies (e.g., target ±10%)
- Hard backtracking must be implemented to avoid dead ends

**Implementation:** `src/services/constraintSolver.ts`

---

### Step 5 – Replacement Strategy
- If a mod fails due to missing dependencies or incompatibilities:
  - Find substitutes with similar tags, categories, or embedding vectors
  - Use a fallback logic and score proximity to theme

**Implementation:** `src/services/replacementStrategy.ts`

---

### Step 6 – .mrpack Builder
- Build a valid `modrinth.index.json` manifest:
  - Minecraft version
  - Required loader
  - Java version (21)
  - File list with paths, URLs, and hashes
- Zip into `.mrpack` conforming to Modrinth spec.

**Implementation:** `src/services/catalogPackBuilder.ts`

---

## Backend Job Flow

Use asynchronous job processing:
- `POST /api/generate` creates a job
- Worker runs the generation pipeline
- Job statuses returned via `GET /api/generate/:id`
- Completed pack stored in object storage with download URL

**Implementation:** `src/api/routes.ts`, `src/services/jobService.ts`

---

## Core Type Definitions

### CatalogMod
Unified mod representation from Modrinth and CurseForge:
```typescript
interface CatalogMod {
  source: 'modrinth' | 'curseforge';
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
```

### DependencyGraph
Tracks dependency relationships:
```typescript
interface DependencyGraph {
  nodes: Record<string, CatalogMod>;
  edges: Array<{
    from: string;
    to: string;
    dependencyType: 'required' | 'optional' | 'incompatible' | 'embedded';
  }>;
}
```

### SolverState
Maintains constraint solver state:
```typescript
interface SolverState {
  selected: Map<string, CatalogMod>;
  rejected: Set<string>;
  dependencyGraph: DependencyGraph;
  reasons: Record<string, string[]>;
}
```

---

## Key Requirements

### Functional
1. **Candidate retrieval** from Modrinth and CurseForge:
   - Search + filter by Minecraft version + mod loader
   - Fetch compatible versions
2. **Theme interpretation**:
   - LLM interprets theme into intent profile only
   - Does not select mods directly
3. **Deterministic resolver**:
   - Enforced baseline mods
   - Dependency closure (required deps, recursive)
   - Conflict resolution + substitution via alternates
4. **Pack builder**:
   - Generate `.mrpack` referencing Modrinth downloads (no jar redistribution)
   - Generate `report.json` (detailed, for debugging)

### Non-Functional (Security & Reliability)
- Do not expose API keys to the client
- Rate-limit endpoints
- Validate and sanitize all inputs
- Constrain LLM output with JSON schema validation
- Prevent SSRF / arbitrary URL fetching
- Enforce timeouts and request budgets for external calls
- Structured logging without secrets

---

## Source File Awareness

When editing or refactoring:
- Consider source files in the workspace
- Open files before prompting where possible
- Use `#filename` or `#symbol` to attach context
- Always preserve existing API contracts unless changing intentionally

---

## Coding Style / Expectations

- Use TypeScript idioms
- Write pure functions where possible
- Prefer immutability in scoring and resolution pipelines
- Write clear types for:
  - `CatalogMod`
  - `DependencyGraph`
  - `SolverState`
- Add relevant tests for:
  - dependency resolution
  - replacement logic
  - `.mrpack` manifest correctness

---

## Current Implementation Status

✅ **Completed:**
- Step 1: Theme interpretation (`themeIntent.ts`)
- Step 2: Candidate pool builder (`catalogBuilder.ts`)
- Step 3: Deterministic scoring (`deterministicScoring.ts`)
- Step 4: Constraint solver (`constraintSolver.ts`)
- Step 5: Replacement strategy (`replacementStrategy.ts`)
- Step 6: .mrpack builder (`catalogPackBuilder.ts`)
- Advanced dependency resolver (`dependencyResolver.ts`)
- Job processing system (`jobService.ts`)
- API endpoints (`routes.ts`)

✅ **Test Coverage:**
- 30 tests passing (3 test files)
- Dependency resolution (15 tests)
- Replacement strategy (1 test)
- Pack builder (14 tests)

✅ **Documentation:**
- Implementation guide: `docs/IMPLEMENTATION_SUMMARY.md`
- Deployment guide: `docs/DEPLOYMENT.md`
- Cleanup summary: `docs/CLEANUP_SUMMARY.md`

---

## Tech Stack

- **Backend:** Node.js + TypeScript + Express
- **Frontend:** HTML + CSS + JavaScript (plain)
- **AI:** Claude (Anthropic API) - theme interpretation only
- **Database:** Supabase (auth, job tracking)
- **Mod Sources:** Modrinth API + CurseForge API
- **Package Management:** npm

---

When responding, ask follow-ups only if necessary, and produce code ready to apply directly in the workspace.
