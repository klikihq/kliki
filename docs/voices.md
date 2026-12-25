# Voices

Kliki can read the words of a demo aloud: in ready-made voices, or in the voice of someone in your team who agrees.
This works only after an admin has set up a provider, and you pay that provider directly.

## Set it up

**Settings → Speech** takes one of these:

- **ElevenLabs**, with your API key. The key needs access to Text to Speech and to Voices (read), and for cloned voices
  also to Speech to Text and Voices (write). Their "Default" voices end on 31 December 2026. If your account has no
  other voice, add one from their Voice Library to your voices; for the API that needs a paid plan. Kliki offers default,
  library and designed voices, never a clone from your account.
- **Your own server** that speaks OpenAI's audio protocol (`/v1/audio/speech` and `/v1/voices`). On a private address it
  needs `ALLOW_PRIVATE_NETWORK=true`; see [Configuration](configuration.md) for what that opens up.

**Test and save** says one word, so wrong settings show at once. You set the price per 1,000 characters, and two limits
per month: dollars and characters. Speaking stops when either is reached. The price is what you typed; your provider's
bill is what counts.

## Speak a demo

In a demo, **More → Voiceover from text** lists every step with its words. Choose a voice, a speed and a language, then
speak one step or everything that is missing or changed.

- Your own recordings are only replaced if you speak that step yourself.
- **In every language** needs translated words. Translate first, or type them there.
- **How to say words** is a list for the whole workspace: "SQL" is said as "sequel". Captions keep the word as written.
- Personal details such as `{{first_name}}` are spoken with their fallback, because the sound is made once for everyone.
- If you change words later, the step says so until you speak it again.

Viewers read the sentence that is being said. ElevenLabs says when each one starts; for your own server the times are
estimated from the length of the sentences.

**AI voices are always labelled**, standard and cloned: in the player, in HTML files, as a mark in videos, and inside
the sound file. The label goes by what the server made, so a changed demo file or an upload of the same file doesn't
remove it. Someone who edits the sound in another program can.

## Your own voice

An admin has to allow it under **Settings → Speech**, and accept the provider's terms. Then everyone who may edit demos
finds **My voice** in the account menu.

1. Read what you agree to.
2. Read the sentences on the screen aloud. They are random and work once, for ten minutes.
3. The server has the recording turned into text and compares the words. Only then does the provider make the voice, from
   that same recording. If a check fails or can't be made, there is no voice.

The recording isn't stored on this server. What the provider keeps is up to its terms.

**Only you decide** who may use your voice: you alone, people you choose, or everyone who edits demos. Admins can't
override that. You see in which demos it was used, by whom and how often. The assistant for visitors never uses it.

### Taking it back

**Take back and delete** works at once: nothing new can be spoken, even if it was being spoken at that moment. You
choose whether demos keep what the voice has said, or lose the sound and keep the words. The voice is then deleted at the
provider. If that fails, the page says so, and the server tries again until it works.

This also happens when you leave or are removed, when an admin changes or removes the provider, and when the workspace is
deleted.

**What can't be taken back:** files somebody has already downloaded, copies in other places, and
[backups](backup.md) of this server.

### What a cloned voice won't say

It refuses texts that ask for passwords, codes, bank details or money, and texts in which it introduces itself as
someone else. Fixed rules check this in English, German, Spanish and French. If AI is set up, it checks as well, in any
language. In other languages without AI, cloned voices are refused.

### What the checks can't prove

- **They can't prove who is speaking.** They make sure that someone read these words just now. A person who reads aloud
  for someone else, or a good live voice changer, passes.
- The check of the texts goes by the language you say it is in. It can miss something, or refuse a harmless sentence.
- This was tested with a stand-in for the provider, not yet with real voices, ElevenLabs or a speech server.

If a voice was made without that person's consent, an admin can remove the member who made it. That ends the voice and
deletes it at the provider.

## Your own speech server

Kliki brings no voice model. Check the licence of the model you use: many forbid commercial use or cloning. What we
found in December 2026, from their documentation only:

- **Chatterbox** (MIT) can clone voices. Its makers have not maintained it since August 2026. The server
  `chatterbox-tts-api` can make and delete voices as Kliki needs it. It is licensed under AGPL-3.0, and has no
  password of its own, so keep it on a private network.
- **Speaches** (MIT) turns speech into text, which cloned voices need for the check.

A server that can't delete voices can't be used for cloned voices, because taking them back would be a lie.
