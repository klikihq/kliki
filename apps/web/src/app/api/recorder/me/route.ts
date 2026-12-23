import { NextResponse } from 'next/server';
import { recorderWorkspaces } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';

export const OPTIONS = recorderOptions;

/** Who the recorder belongs to and where it may record. */
export const GET = withRecorder(async (_request, device) =>
  NextResponse.json({
    name: device.user.name,
    workspaces: await recorderWorkspaces(device.userId),
  }),
);
