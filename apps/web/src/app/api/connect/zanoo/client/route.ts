import { NextResponse } from 'next/server';
import { zanooClient } from '@/lib/zanoo';

export const dynamic = 'force-dynamic';

/** Zanoo reads here who is asking to be connected, and where it may send people back to. */
export const GET = () =>
  NextResponse.json(zanooClient(), { headers: { 'Cache-Control': 'public, max-age=300' } });
