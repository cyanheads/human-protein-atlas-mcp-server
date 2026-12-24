/**
 * @fileoverview Server-specific configuration, parsed from environment variables
 * on first use. Framework settings (transport, logging, auth) stay with
 * `@cyanheads/mcp-ts-core`.
 * @module config/server-config
 */

import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

/** Folder the server creates inside the user's cache folder. */
const CACHE_FOLDER_NAME = 'human-protein-atlas-mcp-server';

const ServerConfigSchema = z.object({
  indexDir: z
    .string()
    .optional()
    .describe('Folder for downloaded data files and refreshed vocabularies.'),
  clampLimits: z
    .stringbool()
    .default(true)
    .describe("Lower a limit or gene list over a tool's cap instead of refusing it."),
});

/** Parsed server settings. `indexDir` is always absolute. */
export interface ServerConfig {
  clampLimits: boolean;
  indexDir: string;
}

/**
 * The user's cache folder plus this server's name: `%LOCALAPPDATA%` on Windows,
 * `~/Library/Caches` on macOS, `$XDG_CACHE_HOME` or `~/.cache` elsewhere. Never
 * the working directory, which `npx` can start anywhere.
 */
export function defaultIndexDir(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  switch (platform) {
    case 'win32':
      return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), CACHE_FOLDER_NAME);
    case 'darwin':
      return join(home, 'Library', 'Caches', CACHE_FOLDER_NAME);
    default: {
      // The XDG spec says a relative value is invalid and must be ignored.
      const xdg = env.XDG_CACHE_HOME;
      return join(xdg && isAbsolute(xdg) ? xdg : join(home, '.cache'), CACHE_FOLDER_NAME);
    }
  }
}

let cached: ServerConfig | undefined;

/**
 * The server settings, parsed once per process.
 *
 * @throws {McpError} `ConfigurationError` naming the variable that failed.
 */
export function getServerConfig(): ServerConfig {
  if (!cached) {
    const parsed = parseEnvConfig(ServerConfigSchema, {
      indexDir: 'HPA_INDEX_DIR',
      clampLimits: 'HPA_CLAMP_LIMITS',
    });
    cached = {
      clampLimits: parsed.clampLimits,
      indexDir: resolve(parsed.indexDir ?? defaultIndexDir()),
    };
  }
  return cached;
}
