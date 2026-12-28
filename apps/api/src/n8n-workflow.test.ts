import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repoRoot } from '@ips/db';
import { expect, test } from 'vitest';

type Item = { json: Record<string, unknown>; binary?: Record<string, { fileName?: string; mimeType?: string }> };
type Node = { name: string; type: string; parameters: Record<string, unknown>; credentials?: unknown };

const text = readFileSync(path.join(repoRoot, 'n8n/email-intake.json'), 'utf8');
const workflow = JSON.parse(text) as { nodes: Node[]; connections: Record<string, { main: { node: string }[][] }> };
const node = (name: string) => workflow.nodes.find((n) => n.name === name)!;

/** Runs a Code node's script the way n8n does, with only the helpers these scripts use. */
function run(name: string, input: Item[], others: Record<string, Item[]> = {}): Item[] {
  const script = new Function('$input', '$', node(name).parameters.jsCode as string);
  return script({ all: () => input }, (other: string) => ({ all: () => others[other]! })) as Item[];
}

const file = (fileName: string, mimeType = 'application/pdf') => ({ fileName, mimeType });
const email = (id: string, ...files: ReturnType<typeof file>[]): Item => ({
  json: { id },
  ...(files.length ? { binary: Object.fromEntries(files.map((f, i) => [`attachment_${i}`, f])) } : {}),
});

test('each PDF becomes its own item, numbered within its email', () => {
  const items = run('Split attachments', [
    email('a', file('logo.png', 'image/png'), file('SCAN.PDF'), file('x.pdf', 'application/octet-stream')),
    email('b', file('statement', 'application/pdf')),
    email('c', file('logo.png', 'image/png')),
    email('d'),
  ]);
  expect(items.map((i) => [i.json.messageId, i.json.attachmentNumber, i.binary?.file?.fileName])).toEqual([
    ['a', 1, 'SCAN.PDF'], ['a', 2, 'x.pdf'], ['b', 1, 'statement'], ['c', undefined, undefined], ['d', undefined, undefined],
  ]);
  expect(items.map((i) => i.json.hasPdf)).toEqual([true, true, true, false, false]);
});

const sent = (...ids: string[]): Item[] => ids.map((messageId) => ({ json: { messageId } }));
const replies = (...codes: (number | undefined)[]): Item[] => codes.map((statusCode) => ({ json: { statusCode } }));
const handled = (ids: string[], codes: (number | undefined)[]) =>
  run('Handled emails', replies(...codes), { 'Has PDF?': sent(...ids) }).map((i) => i.json.messageId);

test('an email is done only when every attachment was accepted or refused for good', () => {
  expect(handled(['a', 'a', 'b', 'c'], [201, 422, 200, 413])).toEqual(['a', 'b', 'c']);
  expect(handled(['a', 'a', 'b'], [201, 500, 201])).toEqual(['b']);
  expect(handled(['a'], [401])).toEqual([]);
  // No answer at all: the app was not running.
  expect(handled(['a'], [undefined])).toEqual([]);
});

test('the nodes are wired so that only finished emails are labelled', () => {
  const next = (name: string, branch = 0) => workflow.connections[name]!.main[branch]!.map((c) => c.node);
  expect(next('Every 2 minutes')).toEqual(['Get emails']);
  expect(next('Get emails')).toEqual(['Split attachments']);
  expect(next('Split attachments')).toEqual(['Has PDF?']);
  expect(next('Has PDF?', 0)).toEqual(['Send to app']);
  expect(next('Has PDF?', 1)).toEqual(['Add label']);
  expect(next('Send to app')).toEqual(['Handled emails']);
  expect(next('Handled emails')).toEqual(['Add label']);
  expect(node('Get emails').parameters).toMatchObject({ filters: { q: 'has:attachment filename:pdf -label:ips-processed' } });
});

test('the file holds no credentials, keys or addresses', () => {
  expect(workflow.nodes.filter((n) => n.credentials)).toEqual([]);
  expect(text).not.toMatch(/Bearer [A-Za-z0-9]/);
  expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
});

test('n8n keeps no copy of the emails fetched by its scheduled runs', () => {
  expect((workflow as unknown as { settings: unknown }).settings).toMatchObject({
    saveDataSuccessExecution: 'none', saveDataErrorExecution: 'none',
  });
});

test('n8n is started on this computer only, outside the project, and only on a Node it supports', async () => {
  const launcher = (await import(pathToFileURL(path.join(repoRoot, 'scripts/n8n-launch.mjs')).href)) as {
    launch(nodeVersion: string, env: Record<string, string>): { error: string } | { cwd: string; env: Record<string, string> };
  };
  const started = launcher.launch('24.18.0', { PATH: 'x' }) as { cwd: string; env: Record<string, string> };

  expect(started.env).toMatchObject({ PATH: 'x', N8N_LISTEN_ADDRESS: '127.0.0.1' });
  // n8n reads a .env file where it is started, and this project's holds the app's keys.
  expect(path.relative(repoRoot, started.cwd).startsWith('..') || path.isAbsolute(path.relative(repoRoot, started.cwd))).toBe(true);
  expect(launcher.launch('22.13.0', {})).toEqual({ error: expect.stringContaining('Node 24') });
});
