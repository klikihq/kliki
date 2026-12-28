import { newScene, walkthrough } from '@kliki/studio/board';
import { expect, it } from 'vitest';
import { postText } from './post-text';

it('makes a text to post from the words of the video', () => {
  const base = walkthrough({ title: 'x', end: '', button: '', steps: [] });
  const scenes = [
    newScene('title', { text: 'Orders without the *paperwork*' }),
    newScene('screen', { text: 'Find any order' }),
    newScene('screen', { text: 'Find any order' }),
    newScene('quote', { text: 'It just works', note: 'Eva, Acme' }),
    newScene('end', { text: 'Try it', button: 'Start now' }),
  ];
  expect(postText({ ...base, scenes })).toBe(
    'Orders without the paperwork\n\n• Find any order\n• “It just works” Eva, Acme\n\nTry it → Start now\n',
  );
});
