import { readFile } from 'node:fs/promises';
import { withUser } from '@/lib/api';
import { recorderFile } from '@/lib/recorder-file';
import { jsonError } from '@/lib/request';

export const GET = withUser(
  async () => {
    const path = await recorderFile();
    if (!path) return jsonError('not_found', 404);
    return new Response(new Uint8Array(await readFile(path)), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="recorder.zip"',
      },
    });
  },
  { changes: false },
);
