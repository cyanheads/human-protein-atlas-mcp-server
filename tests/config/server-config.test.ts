/**
 * @fileoverview Tests for the server's own settings: read from the environment, blank,
 * and wrong.
 * @module tests/config/server-config.test
 */

import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/config/server-config.js';
import { defaultIndexDir } from '@/config/server-config.js';
import { importFresh } from '../helpers/fake-atlas.js';

const NAME = 'human-protein-atlas-mcp-server';

/** The settings of a process that starts with these variables, undefined ones unset. */
async function configFor(
  env: Readonly<Partial<Record<'HPA_CLAMP_LIMITS' | 'HPA_INDEX_DIR', string>>>,
): Promise<ServerConfig> {
  vi.stubEnv('HPA_CLAMP_LIMITS', env.HPA_CLAMP_LIMITS);
  vi.stubEnv('HPA_INDEX_DIR', env.HPA_INDEX_DIR);
  const { getServerConfig } = await importFresh(() => import('@/config/server-config.js'));
  return getServerConfig();
}

afterEach(() => void vi.unstubAllEnvs());

describe('the settings', () => {
  it('have defaults', async () => {
    const config = await configFor({});
    expect(config).toEqual({ clampLimits: true, indexDir: defaultIndexDir() });
    expect(isAbsolute(config.indexDir)).toBe(true);
    expect(config.indexDir.startsWith(process.cwd())).toBe(false);
  });

  it.each(['', '   '])('have the same defaults when they are %j', async (blank) => {
    await expect(configFor({ HPA_CLAMP_LIMITS: blank, HPA_INDEX_DIR: blank })).resolves.toEqual({
      clampLimits: true,
      indexDir: defaultIndexDir(),
    });
  });

  it('are read once', async () => {
    vi.stubEnv('HPA_CLAMP_LIMITS', 'false');
    const { getServerConfig } = await importFresh(() => import('@/config/server-config.js'));
    const first = getServerConfig();
    vi.stubEnv('HPA_CLAMP_LIMITS', 'true');
    expect(getServerConfig()).toBe(first);
    expect(first.clampLimits).toBe(false);
  });
});

describe('HPA_INDEX_DIR', () => {
  it('is used as it is when it is absolute', async () => {
    const { indexDir } = await configFor({ HPA_INDEX_DIR: '/srv/atlas data/index' });
    expect(indexDir).toBe(resolve('/srv/atlas data/index'));
  });

  it('is below the working directory when it is relative', async () => {
    const { indexDir } = await configFor({ HPA_INDEX_DIR: 'data/index' });
    expect(indexDir).toBe(join(process.cwd(), 'data', 'index'));
  });
});

describe('HPA_CLAMP_LIMITS', () => {
  it.each([
    ['true', true],
    ['TRUE', true],
    ['1', true],
    ['false', false],
    ['False', false],
    ['0', false],
    ['off', false],
    ['no', false],
  ])('of %s is %s', async (value, clampLimits) => {
    expect((await configFor({ HPA_CLAMP_LIMITS: value })).clampLimits).toBe(clampLimits);
  });

  it.each(['maybe', '2', 'fales'])('of %s stops the server, by its name', async (value) => {
    const error = await configFor({ HPA_CLAMP_LIMITS: value }).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    if (!(error instanceof McpError)) throw new Error('Not refused.', { cause: error });
    expect(error.code).toBe(JsonRpcErrorCode.ConfigurationError);
    expect(error.message).toContain('HPA_CLAMP_LIMITS');
  });
});

describe('the folder without a setting', () => {
  it.each<[NodeJS.Platform, Record<string, string>, expected: string]>([
    ['darwin', {}, '/home/ada/Library/Caches'],
    ['darwin', { XDG_CACHE_HOME: '/xdg' }, '/home/ada/Library/Caches'],
    ['linux', {}, '/home/ada/.cache'],
    ['linux', { XDG_CACHE_HOME: '/xdg' }, '/xdg'],
    ['linux', { XDG_CACHE_HOME: '' }, '/home/ada/.cache'],
    // The XDG specification has a relative one ignored.
    ['linux', { XDG_CACHE_HOME: 'cache' }, '/home/ada/.cache'],
    ['freebsd', {}, '/home/ada/.cache'],
    ['win32', { LOCALAPPDATA: '/users/ada/AppData/Local' }, '/users/ada/AppData/Local'],
    ['win32', {}, '/home/ada/AppData/Local'],
    ['win32', { LOCALAPPDATA: '' }, '/home/ada/AppData/Local'],
  ])('on %s with %j is in %s', (platform, env, expected) => {
    expect(defaultIndexDir(env, platform, '/home/ada')).toBe(join(expected, NAME));
  });

  it('is in the home folder of the user', () => {
    expect(defaultIndexDir({}, 'linux')).toBe(join(homedir(), '.cache', NAME));
  });
});
