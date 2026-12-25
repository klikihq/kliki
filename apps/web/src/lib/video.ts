import 'server-only';
import { DEMO_LIMITS } from '@kliki/schema';
import { BufferSource, BufferTarget, Input, MP4, Mp4OutputFormat, Output } from 'mediabunny';
import { EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource } from 'mediabunny';

/**
 * Clips. The browser turns every recording and upload into H.264 and AAC in an MP4
 * before sending it. Here the pictures and the sound are taken out, measured and put
 * in a new file, without ever being decoded: whatever else was in the file (places,
 * names, other tracks) is gone, and the server never runs a decoder on a stranger's film.
 */

export type VideoErrorCode = 'not_video' | 'too_long' | 'empty';

export class VideoError extends Error {
  constructor(public readonly code: VideoErrorCode) {
    super(code);
    this.name = 'VideoError';
  }
}

export type ProcessedVideo = {
  bytes: Uint8Array;
  seconds: number;
  width: number;
  height: number;
  sound: boolean;
};

/** More pictures than 60 a second for the longest clip is no clip. */
const MAX_PACKETS = DEMO_LIMITS.videoSeconds * 60 * 2;

export async function processVideo(input: Uint8Array): Promise<ProcessedVideo> {
  const file = new Input({ source: new BufferSource(input), formats: [MP4] });
  try {
    if (!(await file.canRead())) throw new VideoError('not_video');
    const [video, audio] = [await file.getPrimaryVideoTrack(), await file.getPrimaryAudioTrack()];
    if (!video || (await video.getCodec()) !== 'avc') throw new VideoError('not_video');
    if (audio && (await audio.getCodec()) !== 'aac') throw new VideoError('not_video');
    const [width, height] = [await video.getDisplayWidth(), await video.getDisplayHeight()];
    if (width < 16 || height < 16 || width > 4096 || height > 4096)
      throw new VideoError('not_video');

    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const pictures = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(pictures, { rotation: await video.getRotation() });
    const sound = audio && new EncodedAudioPacketSource('aac');
    if (sound) output.addAudioTrack(sound);
    await output.start();

    let seconds = 0;
    let count = 0;
    const keep = async <T extends { timestamp: number; duration: number }>(
      packets: AsyncIterable<T>,
      add: (packet: T, first: boolean) => Promise<void>,
    ) => {
      let first = true;
      for await (const packet of packets) {
        const end = packet.timestamp + packet.duration;
        if (!Number.isFinite(end) || end > DEMO_LIMITS.videoSeconds + 1 || ++count > MAX_PACKETS)
          throw new VideoError('too_long');
        seconds = Math.max(seconds, end);
        await add(packet, first);
        first = false;
      }
    };
    const decoderConfig = await video.getDecoderConfig();
    if (!decoderConfig) throw new VideoError('not_video');
    await keep(new EncodedPacketSink(video).packets(), (p, first) =>
      pictures.add(p, first ? { decoderConfig } : undefined),
    );
    if (!count) throw new VideoError('empty');
    if (audio && sound) {
      const config = await audio.getDecoderConfig();
      if (!config) throw new VideoError('not_video');
      await keep(new EncodedPacketSink(audio).packets(), (p, first) =>
        sound.add(p, first ? { decoderConfig: config } : undefined),
      );
    }
    await output.finalize();
    if (seconds < 0.1) throw new VideoError('empty');
    return {
      bytes: new Uint8Array(target.buffer!),
      seconds: Math.round(seconds * 100) / 100,
      width,
      height,
      sound: !!audio,
    };
  } catch (error) {
    // Whatever the reader stumbles over is a file that isn't what it says.
    if (error instanceof VideoError) throw error;
    throw new VideoError('not_video');
  } finally {
    file.dispose();
  }
}
