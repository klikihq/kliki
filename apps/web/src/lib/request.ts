import 'server-only';
import { DemoFileError } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { getEnv } from '@/env';
import { AudioError } from './audio';
import { VideoError } from './video';
import { DemoError } from './demos';
import { ImageError } from './images';
import { RecorderError } from './recorder';
import { RuleError } from './rule-error';
import { WorkspaceError } from './workspaces';

/**
 * Cross-site request check for route handlers that change data (server actions
 * do this themselves). Browsers always send Origin on cross-site POSTs.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin) return origin === new URL(getEnv().APP_URL).origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

/**
 * One connection has a whole IPv6 network of its own, usually a /64, and could take a new
 * address for every try. So all of it counts as one.
 */
export function network(address: string): string {
  const plain = address.split('%')[0]!.toLowerCase();
  if (!plain.includes(':')) return plain;
  const [start = '', end] = plain.split('::');
  const parts = start.split(':').filter(Boolean);
  if (end !== undefined) {
    const rest = end.split(':').filter(Boolean);
    while (parts.length + rest.length < 8) parts.push('0');
    parts.push(...rest);
  }
  return `${parts
    .slice(0, 4)
    .map((p) => p.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/** The visitor's address as set by client-ip.cjs. Used only for rate limits, never stored. */
export function clientAddress(request: Request): string {
  return network(request.headers.get('x-client-ip') ?? 'unknown');
}

export class BodyTooLarge extends Error {}

/** Reads a request body, stopping as soon as it passes `max` bytes. */
export async function readBody(request: Request, max: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > max) throw new BodyTooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new BodyTooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export class BadJson extends Error {}

export async function readJson(request: Request, max = 64 * 1024): Promise<unknown> {
  const body = await readBody(request, max);
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new BadJson();
  }
}

export function jsonError(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Known rule violations become JSON errors; anything else is a real failure and is rethrown. */
export function errorResponse(error: unknown) {
  if (error instanceof WorkspaceError)
    return jsonError(error.code, error.code === 'not_found' ? 404 : 403);
  if (error instanceof RecorderError) return jsonError(error.code, 409);
  if (error instanceof DemoError)
    return jsonError(error.code, error.code === 'too_large' ? 413 : 422);
  if (error instanceof ImageError) return jsonError(`image_${error.code}`, 422);
  if (error instanceof AudioError) return jsonError(`audio_${error.code}`, 422);
  if (error instanceof VideoError) return jsonError(`video_${error.code}`, 422);
  if (error instanceof BodyTooLarge) return jsonError('too_large', 413);
  if (error instanceof BadJson) return jsonError('invalid', 400);
  if (error instanceof DemoFileError) return jsonError(`file_${error.code}`, 422);
  if (error instanceof RuleError)
    return NextResponse.json(
      { error: 'rule', message: error.key },
      { status: 422, headers: { 'Cache-Control': 'no-store' } },
    );
  if (error instanceof ZodError) return jsonError('invalid', 422);
  throw error;
}
