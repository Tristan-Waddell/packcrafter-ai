export function parseThemeSearchMode(value?: string): 'ai' | 'classic' {
  const mode = value ?? 'ai';
  if (mode !== 'classic' && mode !== 'ai') throw new Error('--theme-search must be classic or ai.');
  return mode;
}
