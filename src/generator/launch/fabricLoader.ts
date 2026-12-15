/** Resolve once per generation so the report, manifest and launch use the same version. */
export async function latestStableFabricLoader(minecraftVersion: string, fetcher: typeof fetch = fetch): Promise<string> {
  const response = await fetcher(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(minecraftVersion)}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Fabric metadata returned HTTP ${response.status}.`);
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error('Fabric metadata returned an invalid loader list.');
  const entry = data.find((item: unknown) => {
    if (!item || typeof item !== 'object' || !('loader' in item)) return false;
    const loader = (item as { loader?: unknown }).loader;
    return !!loader && typeof loader === 'object' && 'stable' in loader && loader.stable === true
      && 'version' in loader && typeof loader.version === 'string' && /^\d+(?:\.\d+)+$/.test(loader.version);
  }) as { loader: { version: string } } | undefined;
  if (!entry) throw new Error('Fabric metadata contains no stable loader for this Minecraft version.');
  return entry.loader.version;
}
