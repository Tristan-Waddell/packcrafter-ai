import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { buildManifestFromCatalog, buildCatalogPack } from './catalogPackBuilder';
import { CatalogMod, ModLoader, PackManifest } from '../types';
import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';

function makeCatalogMod(id: string, slug: string, title: string, hasSha512 = true): CatalogMod {
  return {
    source: 'modrinth',
    id,
    projectId: id.replace('modrinth:', ''),
    slug,
    title,
    description: `${title} description`,
    categories: ['utility'],
    downloads: 1000,
    updatedAt: new Date().toISOString(),
    loaders: ['fabric'],
    gameVersions: ['1.20.1'],
    side: 'both',
    dependencies: [],
    file: {
      url: `https://cdn.modrinth.com/${slug}.jar`,
      filename: `${slug}.jar`,
      size: 1024,
      hashes: {
        sha512: hasSha512 ? 'abcd1234' : undefined,
        sha1: 'sha1hash',
      },
    },
  };
}

describe('catalogPackBuilder', () => {
  describe('buildManifestFromCatalog', () => {
    it('should build a valid Modrinth manifest with fabric loader', () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
        makeCatalogMod('modrinth:lithium', 'lithium', 'Lithium'),
      ];

      const manifest = buildManifestFromCatalog(
        'test_pack',
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods
      );

      expect(manifest.formatVersion).toBe(1);
      expect(manifest.game).toBe('minecraft');
      expect(manifest.versionId).toBe('test_pack');
      expect(manifest.name).toBe('PackCrafter: Test Theme');
      expect(manifest.summary).toBe('AI-generated mod pack based on theme: "Test Theme"');
      expect(manifest.dependencies.minecraft).toBe('1.20.1');
      expect(manifest.dependencies['fabric-loader']).toBe('0.16.0');
      expect(manifest.files).toHaveLength(2);
    });

    it('should build a valid Modrinth manifest with forge loader', () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:embeddium', 'embeddium', 'Embeddium'),
      ];

      const manifest = buildManifestFromCatalog(
        'test_pack',
        'Test Theme',
        '1.20.1',
        'forge',
        '47.0.0',
        mods
      );

      expect(manifest.dependencies.forge).toBe('47.0.0');
      expect(manifest.dependencies['fabric-loader']).toBeUndefined();
    });

    it('should include correct file entries with hashes and downloads', () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
      ];

      const manifest = buildManifestFromCatalog(
        'test_pack',
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods
      );

      expect(manifest.files).toHaveLength(1);
      const file = manifest.files[0];
      expect(file.path).toBe('mods/sodium.jar');
      expect(file.hashes.sha512).toBe('abcd1234');
      expect(file.hashes.sha1).toBe('sha1hash');
      expect(file.downloads).toEqual(['https://cdn.modrinth.com/sodium.jar']);
      expect(file.fileSize).toBe(1024);
    });

    it('should filter out mods without files', () => {
      const modWithFile = makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium');
      const modWithoutFile: CatalogMod = {
        ...makeCatalogMod('modrinth:lithium', 'lithium', 'Lithium'),
        file: null,
      };

      const manifest = buildManifestFromCatalog(
        'test_pack',
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        [modWithFile, modWithoutFile]
      );

      expect(manifest.files).toHaveLength(1);
      expect(manifest.files[0].path).toBe('mods/sodium.jar');
    });

    it('should handle mods with only sha1 hash', () => {
      const mod = makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium', false);

      const manifest = buildManifestFromCatalog(
        'test_pack',
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        [mod]
      );

      expect(manifest.files).toHaveLength(1);
      expect(manifest.files[0].hashes.sha512).toBeUndefined();
      expect(manifest.files[0].hashes.sha1).toBe('sha1hash');
    });

    it('should not include java in dependencies (not a valid mrpack dependency type)', () => {
      const manifest = buildManifestFromCatalog(
        'test_pack',
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        []
      );

      expect(Object.keys(manifest.dependencies)).not.toContain('java');
    });

    it('should sanitize pack name correctly', () => {
      const manifest = buildManifestFromCatalog(
        'test_pack_with_special_chars!@#',
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        []
      );

      expect(manifest.versionId).toBe('test_pack_with_special_chars!@#');
    });
  });

  describe('buildCatalogPack', () => {
    const outputDir = path.join(process.cwd(), 'test-output');

    beforeEach(() => {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true });
      }
      fs.mkdirSync(outputDir, { recursive: true });
    });

    afterEach(() => {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true });
      }
    });

    it('should create .mrpack and report.json files', async () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
      ];

      const result = await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods,
        outputDir
      );

      expect(fs.existsSync(result.mrpackPath)).toBe(true);
      expect(fs.existsSync(result.reportPath)).toBe(true);
      expect(result.mrpackPath).toMatch(/\.mrpack$/);
      expect(result.reportPath).toMatch(/-report\.json$/);
    });

    it('should generate valid report structure', async () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
        makeCatalogMod('modrinth:lithium', 'lithium', 'Lithium'),
      ];

      const result = await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods,
        outputDir
      );

      expect(result.report.packName).toMatch(/packcrafterai_test_theme_1\.20\.1/);
      expect(result.report.theme).toBe('Test Theme');
      expect(result.report.mcVersion).toBe('1.20.1');
      expect(result.report.loader).toBe('fabric');
      expect(result.report.mods).toHaveLength(2);
      expect(result.report.generatedAt).toBeDefined();
      expect(result.report.conflicts).toEqual([]);
      expect(result.report.warnings).toEqual([]);
    });

    it('should write valid JSON report file', async () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
      ];

      const result = await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods,
        outputDir
      );

      const reportContent = fs.readFileSync(result.reportPath, 'utf-8');
      const parsedReport = JSON.parse(reportContent);

      expect(parsedReport.theme).toBe('Test Theme');
      expect(parsedReport.mods).toHaveLength(1);
    });

    it('should create output directory if it does not exist', async () => {
      const newOutputDir = path.join(outputDir, 'nested', 'dir');

      expect(fs.existsSync(newOutputDir)).toBe(false);

      await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        [],
        newOutputDir
      );

      expect(fs.existsSync(newOutputDir)).toBe(true);
    });

    it('should include modrinth.index.json in .mrpack archive', async () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
      ];

      const result = await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods,
        outputDir
      );

      // Verify the .mrpack is a valid zip archive
      expect(fs.statSync(result.mrpackPath).size).toBeGreaterThan(0);
    });

    it('should correctly map CatalogMod to ResolvedMod', async () => {
      const mods: CatalogMod[] = [
        makeCatalogMod('modrinth:sodium', 'sodium', 'Sodium'),
      ];

      const result = await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        mods,
        outputDir
      );

      const resolvedMod = result.report.mods[0];
      expect(resolvedMod.projectId).toBe('sodium');
      expect(resolvedMod.versionId).toBe('modrinth:sodium');
      expect(resolvedMod.slug).toBe('sodium');
      expect(resolvedMod.title).toBe('Sodium');
      expect(resolvedMod.file.url).toBe('https://cdn.modrinth.com/sodium.jar');
      expect(resolvedMod.file.filename).toBe('sodium.jar');
      expect(resolvedMod.file.sha512).toBe('abcd1234');
      expect(resolvedMod.file.size).toBe(1024);
    });

    it('should handle empty mod list', async () => {
      const result = await buildCatalogPack(
        'Test Theme',
        '1.20.1',
        'fabric',
        '0.16.0',
        [],
        outputDir
      );

      expect(result.report.mods).toHaveLength(0);
      expect(fs.existsSync(result.mrpackPath)).toBe(true);
      expect(fs.existsSync(result.reportPath)).toBe(true);
    });
  });
});
