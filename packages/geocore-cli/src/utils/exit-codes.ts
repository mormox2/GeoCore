export const EXIT_CODES = {
  SUCCESS: 0,
  VALIDATION_FAILED: 1,
  /** `serve` or `studio` could not start listening (e.g. the port is taken). */
  SERVER_ERROR: 1,
  COMMAND_ERROR: 2,
  CONFIG_ERROR: 3,
  FILESYSTEM_ERROR: 4,
} as const;
