/** Looks a storyboard over before a video is made of it. */
import { possibleShots, type Board, type Scene, type StepAbout } from './board';
import { reading, type Facts, type Plan } from './timing';

export type Problem = {
  kind:
    | 'short'
    | 'small'
    | 'empty'
    | 'private'
    | 'noEnd'
    | 'noButton'
    | 'long'
    | 'place'
    | 'typing'
    | 'untyped';
  /** The scene it is about, by its id. */
  scene: string | null;
  /** What was found, such as a mail address. */
  found?: string;
  /** The storyboard without this problem, where that can be done without a person. */
  fix?: Board;
};

const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
/** Addresses nobody reads. */
const EXAMPLE = /@(?:[\w-]+\.)*(?:example\.\w+|example|test|invalid|localhost)$/i;
const NOTHING =
  /\b(no (data|results?|items?|records?|entries|orders|projects|\w+ (yet|found))|nothing (here|to show|yet|found))\b/i;
const LONG = 90;

const swap = (board: Board, id: string, more: Partial<Scene>): Board => ({
  ...board,
  scenes: board.scenes.map((s) => (s.id === id ? { ...s, ...more } : s)),
});

export function check(
  board: Board,
  plan: Plan,
  about: {
    steps: StepAbout[];
    facts: Facts;
    /** The words that can be read on a screen, where they are known. */
    words: (step: string) => string;
  },
): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const phone = board.look.shape !== 'wide';
  for (const part of plan.parts) {
    const scene = board.scenes.find((s) => s.id === part.scene.id);
    if (!scene) continue;
    const { id } = scene;
    const needed = reading(part.scene, 'quick');
    const read = part.words[1] - part.words[0];
    if (scene.seconds !== null && scene.text && read < needed - 0.4)
      problems.push({ kind: 'short', scene: id, fix: swap(board, id, { seconds: null }) });
    if (scene.kind !== 'screen' || !scene.step) continue;
    const step = about.steps.find((s) => s.id === scene.step);
    const screen = about.facts.screen(scene.step);
    const field = about.facts.entry(scene.step);
    if (scene.shot === 'type' && field && !field.letters && !scene.typed.trim())
      problems.push({ kind: 'untyped', scene: id });
    // The box is clicked, but the next scene doesn't show what was typed.
    if (scene.shot === 'click' && field?.letters && !part.typing)
      problems.push({ kind: 'typing', scene: id, fix: swap(board, id, { shot: 'type' }) });
    if (part.shot === 'whole' && scene.shot !== 'whole')
      problems.push({ kind: 'place', scene: id });
    // On a phone, a whole computer screen is as wide as a thumb is long.
    else if (phone && screen && screen.width > 700 && ['whole', 'build'].includes(part.shot)) {
      const closer = possibleShots(step, scene).find((s) => s === 'cards' || s === 'lift');
      const fix = closer && { fix: swap(board, id, { shot: closer }) };
      problems.push({ kind: 'small', scene: id, ...fix });
    }
    if (seen.has(scene.step)) continue;
    seen.add(scene.step);
    const words = about.words(scene.step);
    const mail = words.match(new RegExp(MAIL, 'g'))?.find((m) => !EXAMPLE.test(m));
    if (mail) problems.push({ kind: 'private', scene: id, found: mail });
    const nothing = NOTHING.exec(words)?.[0];
    if (nothing) problems.push({ kind: 'empty', scene: id, found: nothing });
  }
  const end = board.scenes.findLast((s) => s.kind === 'end');
  if (!end) problems.push({ kind: 'noEnd', scene: null });
  else if (!end.button.trim()) problems.push({ kind: 'noButton', scene: end.id });
  if (board.style === 'launch' && plan.seconds > LONG) problems.push({ kind: 'long', scene: null });
  return problems;
}
