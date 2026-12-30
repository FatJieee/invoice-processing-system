import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { expect, test } from 'vitest';
import { listen } from './listen.js';

test('a port already in use is an error, not a successful start', async () => {
  const other = createServer();
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
  const { port } = other.address() as AddressInfo;
  try {
    await expect(listen(express(), port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
  } finally {
    other.close();
  }
});

test('listens on the loopback address only', async () => {
  const server = await listen(express(), 0);
  expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  server.close();
});

test('listens on every address when the host says so', async () => {
  const server = await listen(express(), 0, '0.0.0.0');
  expect((server.address() as AddressInfo).address).toBe('0.0.0.0');
  server.close();
});
