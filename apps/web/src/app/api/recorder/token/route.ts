import { ConnectTokenInput } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { redeemCode } from '@/lib/recorder';
import { openRecorderRoute, recorderOptions } from '@/lib/recorder-api';
import { readJson } from '@/lib/request';

export const OPTIONS = recorderOptions;

/** Swaps a one-time code from the approval page for a recording token. */
export const POST = openRecorderRoute(async (request) => {
  const { code, verifier } = ConnectTokenInput.parse(await readJson(request));
  return NextResponse.json({ token: await redeemCode(code, verifier) });
});
