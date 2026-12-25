import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assertValidKey,
  InvalidKeyError,
  LocalStorage,
  newKey,
  S3Storage,
  verifySignedKey,
} from './index';

const SECRET = 'x'.repeat(40);
let root: string;
let storage: LocalStorage;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'storage-test-'));
  storage = new LocalStorage({
    root,
    publicBaseUrl: 'http://localhost:3000/',
    signingSecret: SECRET,
  });
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('keys', () => {
  it('generates random keys under the workspace prefix', () => {
    const a = newKey('ws_1', 'images', 'PNG');
    const b = newKey('ws_1', 'images', 'png');
    expect(a).toMatch(/^ws_1\/images\/[0-9a-f]{32}\.png$/);
    expect(a).not.toBe(b);
  });

  it.each(['../etc/passwd', 'a/../../b', '/abs', 'a//b', 'a/./b', 'a\\b', '', 'a/b/', 'a%2f..'])(
    'rejects %j',
    (key) => {
      expect(() => assertValidKey(key)).toThrow(InvalidKeyError);
    },
  );

  it('rejects odd extensions', () => {
    expect(() => newKey('ws', 'images', 'p/ng')).toThrow(InvalidKeyError);
  });
});

describe('LocalStorage', () => {
  it('stores, reads, checks and deletes a file', async () => {
    const key = newKey('ws', 'images', 'txt');
    await storage.put(key, new TextEncoder().encode('hello'), { contentType: 'text/plain' });
    expect(await storage.exists(key)).toBe(true);

    const file = await storage.get(key);
    expect(file?.size).toBe(5);
    expect(file?.contentType).toBe('text/plain');
    expect(await text(file!.body)).toBe('hello');

    await storage.delete(key);
    expect(await storage.exists(key)).toBe(false);
    expect(await storage.get(key)).toBeNull();
    await storage.put(key, Buffer.from('0123456789'), { contentType: 'image/png' });
    const part = await storage.get(key, { from: 2, to: 4 });
    expect(part!.size).toBe(10);
    expect(await text(part!.body)).toBe('234');
  });

  it('leaves no temporary files behind', async () => {
    await storage.put('ws/a/file.bin', new Uint8Array([1, 2, 3]));
    expect(await readdir(join(root, 'ws', 'a'))).toEqual(['file.bin']);
  });

  it('refuses traversal on every method', async () => {
    await expect(storage.put('../x', new Uint8Array())).rejects.toThrow(InvalidKeyError);
    await expect(storage.get('../x')).rejects.toThrow(InvalidKeyError);
    await expect(storage.delete('a/../../x')).rejects.toThrow(InvalidKeyError);
  });

  it('signs links that expire and cannot be altered', async () => {
    const url = new URL(await storage.signedUrl('ws/a/file.png', { expiresInSeconds: 60 }));
    expect(url.origin + url.pathname).toBe('http://localhost:3000/api/files/ws/a/file.png');
    const expires = url.searchParams.get('expires');
    const signature = url.searchParams.get('signature');

    expect(verifySignedKey(SECRET, 'ws/a/file.png', expires, signature)).toBe(true);
    expect(verifySignedKey(SECRET, 'ws/a/other.png', expires, signature)).toBe(false);
    expect(verifySignedKey('y'.repeat(40), 'ws/a/file.png', expires, signature)).toBe(false);
    expect(verifySignedKey(SECRET, 'ws/a/file.png', String(Number(expires) + 1), signature)).toBe(
      false,
    );
    expect(verifySignedKey(SECRET, 'ws/a/file.png', expires, signature, Date.now() + 120_000)).toBe(
      false,
    );
    expect(verifySignedKey(SECRET, 'ws/a/file.png', null, signature)).toBe(false);
  });

  it('requires a long signing secret', () => {
    expect(
      () => new LocalStorage({ root, publicBaseUrl: 'http://x', signingSecret: 'short' }),
    ).toThrow();
  });
});

describe('S3Storage', () => {
  // Presigning is computed locally, so this runs without a network or bucket.
  // put/get/delete against a real S3 service are not covered here.
  it('creates a presigned link for the key', async () => {
    const s3 = new S3Storage({
      bucket: 'demo-files',
      region: 'us-east-1',
      endpoint: 'http://127.0.0.1:9000',
      accessKeyId: 'test',
      secretAccessKey: 'test-secret',
    });
    const url = new URL(await s3.signedUrl('ws/a/file.png', { expiresInSeconds: 120 }));
    expect(url.pathname).toBe('/demo-files/ws/a/file.png');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('120');
    await expect(s3.signedUrl('../x')).rejects.toThrow(InvalidKeyError);
  });
});

describe('newKey at scale', () => {
  it('always produces a valid key', () => {
    for (let i = 0; i < 5000; i++) expect(() => newKey('ws', 'images', 'png')).not.toThrow();
  });
});
