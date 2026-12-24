/**
 * @fileoverview Starts the real entry point as a client does, over stdio and over
 * HTTP on a free loopback port. Its requests go to a proxy that isn't there, so it
 * answers from the snapshot that ships with it.
 * @module tests/integration/server.int.test
 */

import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const NAME = 'human-protein-atlas-mcp-server';
const ENTRY = fileURLToPath(new URL('../../src/index.ts', import.meta.url));
const SKILL_URI = 'skill://human-protein-atlas-guide/SKILL.md';
const SKILL_FILE = new URL('../../skills/human-protein-atlas-guide/SKILL.md', import.meta.url);
/** Port 9 discards what it gets, and nothing listens on it here. */
const NO_PROXY_THERE = 'http://127.0.0.1:9';
const INITIALIZE = {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'integration-test', version: '1.0.0' },
};

interface Response {
  error?: { message: string };
  id: number;
  /** Untyped, since each test asserts the shape it reads. */
  result?: any;
}
type Send = (method: string, params?: object) => Promise<Response>;

let home: string;
let server: ChildProcess | undefined;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'hpa-server-'));
});
afterEach(() => {
  // Only a test that failed leaves it running.
  if (server?.exitCode === null) server.kill('SIGKILL');
  server = undefined;
  rmSync(home, { recursive: true, force: true });
});

/** Runs the entry point on Bun, which reads TypeScript and the `@/` paths as they are. */
function start(env: Record<string, string>): ChildProcess {
  server = spawn('bun', [ENTRY], {
    cwd: home,
    env: {
      PATH: process.env.PATH,
      HOME: home,
      HTTPS_PROXY: NO_PROXY_THERE,
      LOGS_DIR: join(home, 'logs'),
      HPA_INDEX_DIR: join(home, 'data'),
      ...env,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return server;
}

/** What both transports must answer, given a way to send one request. */
async function expectAnswers(send: Send): Promise<void> {
  const tools = (await send('tools/list')).result.tools as { name: string }[];
  expect(tools).toHaveLength(7);

  const { result } = await send('tools/call', {
    name: 'hpa_list_reference',
    arguments: { topic: 'tissues', filter: 'pancreas' },
  });
  expect(result.isError ?? false).toBe(false);
  expect(result.structuredContent.entries[0]).toMatchObject({ value: 'pancreas' });
  expect(result.structuredContent.release).toBe('26.0, 2026-11-11');
  expect(result.content[0].text).toContain('pancreas');

  const failed = await send('tools/call', { name: 'hpa_search_genes', arguments: {} });
  expect(failed.result.isError).toBe(true);
  expect(failed.result.structuredContent.error.data.reason).toBe('no_filter');

  const skill = await send('resources/read', { uri: SKILL_URI });
  expect(skill.result.contents[0].text).toBe(readFileSync(SKILL_FILE, 'utf8'));
}

it('serves over stdio, with only protocol messages on stdout, and stops when asked', async () => {
  const child = start({ MCP_TRANSPORT_TYPE: 'stdio' });
  const exited = once(child, 'exit');
  child.stderr?.resume();
  const waiting = new Map<number, (response: Response) => void>();
  const stray: string[] = [];
  createInterface({ input: child.stdout as NodeJS.ReadableStream }).on('line', (line) => {
    if (!line.startsWith('{"')) {
      stray.push(line);
      return;
    }
    const message = JSON.parse(line) as Response;
    waiting.get(message.id)?.(message);
  });
  let id = 0;
  const write = (message: object) =>
    child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const send: Send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      write({ id, method, params });
    });

  const { result } = await send('initialize', INITIALIZE);
  expect(result.serverInfo).toMatchObject({ name: NAME, title: NAME });
  expect(result.instructions).toContain('hpa_list_reference');
  write({ method: 'notifications/initialized' });
  await expectAnswers(send);
  expect(stray).toEqual([]);

  child.kill('SIGTERM');
  expect(await exited).toEqual([0, null]);
});

it('serves over HTTP on loopback, and stops when asked', async () => {
  // Port 0 takes one that is free, and the log names it once it is open.
  const child = start({
    MCP_TRANSPORT_TYPE: 'http',
    MCP_HTTP_HOST: '127.0.0.1',
    MCP_HTTP_PORT: '0',
  });
  const exited = once(child, 'exit');
  child.stdout?.resume();
  const address = await new Promise<string>((resolve, reject) => {
    createInterface({ input: child.stderr as NodeJS.ReadableStream }).on('line', (line) => {
      const [url] = /http:\/\/127\.0\.0\.1:[1-9]\d*\/mcp/.exec(line) ?? [];
      if (url) resolve(url);
    });
    void exited.then(() => reject(new Error('The server exited before it listened.')));
  });

  let id = 0;
  const send: Send = async (method, params = {}) => {
    const response = await fetch(address, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    expect(response.status).toBe(200);
    const body = await response.text();
    const data = body.startsWith('{') ? body : /^data: (\{.*\})$/m.exec(body)?.[1];
    return JSON.parse(data ?? '') as Response;
  };
  expect((await send('initialize', INITIALIZE)).result.serverInfo.name).toBe(NAME);
  // No session is kept, so a call needs no earlier one.
  await expectAnswers(send);

  child.kill('SIGTERM');
  expect(await exited).toEqual([0, null]);
});
