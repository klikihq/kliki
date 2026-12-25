import type { MessageKey } from '@kliki/i18n';

/** Message for an error code returned by this app's JSON routes. Safe in the browser. */
const messages: Record<string, MessageKey> = {
  signed_out: 'apiErrors.signedOut',
  cross_site: 'common.errorGeneric',
  not_found: 'errors.forbiddenBody',
  forbidden: 'members.noPermission',
  rate_limited: 'common.rateLimited',
  too_large: 'apiErrors.tooLarge',
  invalid: 'common.errorGeneric',
  invalid_content: 'demoErrors.invalid',
  foreign_asset: 'demoErrors.foreignAsset',
  image_too_big: 'apiErrors.imageTooBig',
  image_not_image: 'apiErrors.imageNotImage',
  image_unsupported: 'apiErrors.imageUnsupported',
  image_too_small: 'apiErrors.imageTooSmall',
  image_too_large: 'apiErrors.imageTooLarge',
  image_animated: 'apiErrors.imageAnimated',
  audio_not_audio: 'apiErrors.audioNotAudio',
  audio_too_long: 'apiErrors.audioTooLong',
  audio_empty: 'apiErrors.audioEmpty',
  video_not_video: 'apiErrors.videoNotVideo',
  video_too_long: 'apiErrors.videoTooLong',
  video_empty: 'apiErrors.videoEmpty',
  file_not_a_demo: 'apiErrors.fileNotDemo',
  file_too_new: 'apiErrors.fileTooNew',
  file_invalid: 'apiErrors.fileInvalid',
};

export function apiErrorMessage(code: string | undefined | null): MessageKey {
  return (code && messages[code]) || 'common.errorGeneric';
}
