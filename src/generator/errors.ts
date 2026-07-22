export type GeneratorContractErrorCode =
  | 'MISSING_THEME'
  | 'INVALID_THEME'
  | 'INVALID_MOD_COUNT'
  | 'UNSUPPORTED_GAME'
  | 'UNSUPPORTED_MINECRAFT_EDITION'
  | 'UNSUPPORTED_MINECRAFT_VERSION'
  | 'UNSUPPORTED_LOADER'
  | 'UNSUPPORTED_SOURCE';

export class GeneratorContractError extends Error {
  readonly code: GeneratorContractErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    code: GeneratorContractErrorCode,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'GeneratorContractError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}
