export type SpeechErrorCode =
  | 'bad_key'
  | 'no_permission'
  | 'no_credit'
  | 'no_voice'
  /** The account has no voice we may use. */
  | 'no_voices'
  /** The provider refuses this account or this server's address. */
  | 'blocked'
  | 'bad_request'
  | 'busy'
  | 'unreadable'
  | 'unreachable'
  | 'unsupported';

export class SpeechError extends Error {
  constructor(public readonly code: SpeechErrorCode) {
    super(code);
    this.name = 'SpeechError';
  }
}

/** When a sentence starts, in seconds, and its words. */
export type Cue = { at: number; text: string };

export type Spoken = {
  /** 16-bit mono WAV. */
  wav: Buffer;
  /** null when the provider doesn't say when each word comes. */
  cues: Cue[] | null;
};

export type ProviderVoice = { id: string; name: string; about: string };

export interface SpeechProvider {
  /** Voices anyone may use. Cloned ones are never in here. */
  voices(): Promise<ProviderVoice[]>;
  speak(input: { voice: string; text: string; lang: string; speed: number }): Promise<Spoken>;
  /** What is said in a recording. */
  transcribe(wav: Uint8Array, lang: string): Promise<string>;
  /** Makes a voice from a recording. The name is unique, so the voice can be found again. */
  createVoice(input: { name: string; wav: Uint8Array; lang: string }): Promise<{
    id: string;
    /** The provider wants more proof before it can be used. */
    unproven: boolean;
  }>;
  /** The id of a voice made with this name, also when its creation was never confirmed. */
  findVoice(name: string): Promise<string | null>;
  /** Succeeds as well when the voice is already gone. */
  deleteVoice(id: string): Promise<void>;
}
