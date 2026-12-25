import type { MessageKey } from '@kliki/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { SignedImage } from './use-demo-doc';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const accepted = new Set(['image/png', 'image/jpeg', 'image/webp']);

export class UploadError extends Error {
  constructor(public readonly key: MessageKey) {
    super(key);
  }
}

/**
 * Uploads one screenshot. The server checks the real file type; this only saves a wasted upload.
 * `from` is the picture it is a changed copy of.
 */
export async function uploadImage(demoId: string, file: Blob, from?: string): Promise<SignedImage> {
  if (file.type && !accepted.has(file.type)) throw new UploadError('apiErrors.imageUnsupported');
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError('apiErrors.imageTooBig');
  let response: Response;
  try {
    response = await fetch(`/api/demos/${demoId}/assets${from ? `?from=${from}` : ''}`, {
      method: 'POST',
      body: file,
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    });
  } catch {
    throw new UploadError('common.errorOffline');
  }
  const body = (await response.json().catch(() => ({}))) as SignedImage & { error?: string };
  if (!response.ok) throw new UploadError(apiErrorMessage(body.error));
  return body;
}

export function imageFiles(list: FileList | DataTransferItemList | null | undefined): File[] {
  if (!list) return [];
  const files: File[] = [];
  for (const item of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const file = item instanceof File ? item : item.kind === 'file' ? item.getAsFile() : null;
    if (file && (file.type.startsWith('image/') || file.type === '')) files.push(file);
  }
  return files;
}
