# Codebase Cleanup Summary

**Date:** 2026-02-16

## Removed Files

### Build Outputs & Temporary Files (Deleted)
- `src/dist/` - TypeScript build output (regenerated on build)
- `output/` - Generated modpack outputs
- `test-output/` - Test outputs
- `nul` - Empty/junk file
- `test-generation.ts` - Temporary test script
- `AUDIT_CRASH_REDUCTION.md` - Audit document

### Old Implementation (Moved to `.old/`)
These files were part of the old LLM-based implementation and have been replaced by the new deterministic pipeline:

**Moved to `.old/services/`:**
1. `candidateBuilder.ts` → replaced by `catalogBuilder.ts`
2. `llmSelector.ts` → replaced by deterministic scoring pipeline
3. `packBuilder.ts` → replaced by `catalogPackBuilder.ts`
4. `scoring.ts` → replaced by `deterministicScoring.ts`
5. `selectionPipeline.ts` → replaced by `deterministicGeneration.ts`
6. `selectionPipeline.test.ts` → old test (3 tests removed)
7. `safeMode.integration.test.ts` → old test (2 tests removed)

**Note:** The `.old/` folder is gitignored. You can delete it permanently when ready.

---

## Current Clean Structure

### Active Service Files (11 files)
✅ **New Deterministic Pipeline:**
- `deterministicGeneration.ts` - Main orchestrator
- `catalogBuilder.ts` - Multi-source candidate pool
- `deterministicScoring.ts` - Fixed-weight scoring
- `constraintSolver.ts` - DFS with backtracking
- `replacementStrategy.ts` - Fallback selection
- `catalogPackBuilder.ts` - .mrpack builder
- `themeIntent.ts` - Theme parsing

✅ **Shared Services:**
- `dependencyResolver.ts` - Advanced dependency resolution
- `modrinthClient.ts` - Modrinth API wrapper
- `jobService.ts` - Database job management
- `llmEditor.ts` - Modpack editing (used by history feature)

### Test Files (3 files, 30 tests)
- `dependencyResolver.test.ts` (15 tests)
- `replacementStrategy.test.ts` (1 test)
- `catalogPackBuilder.test.ts` (14 tests)

**Previous:** 5 test files, 33 tests  
**Current:** 3 test files, 30 tests  
**Removed:** 2 test files (old implementation), 3 tests

---

## Verification

✅ **TypeScript:** No errors  
✅ **Tests:** 30/30 passing (520ms)  
✅ **No broken imports**  
✅ **Server starts successfully**

---

## Next Steps

1. Review files in `.old/` folder
2. When satisfied, delete `.old/` folder permanently:
   ```bash
   rm -rf .old
   ```

3. Commit the cleanup:
   ```bash
   git add .
   git commit -m "Clean up codebase: remove old LLM implementation, keep deterministic pipeline"
   ```
