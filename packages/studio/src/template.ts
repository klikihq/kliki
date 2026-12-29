/** The style of a video, its order of scenes and its music, to use for another demo. */
import { newScene, sceneId, type Board, type Scene } from './board';

/** Kinds that show screens of a demo. Everything else can come along as it is. */
const ofDemo = (s: Scene) => ['title', 'screen', 'compare', 'devices'].includes(s.kind);

/** Without the screens, words and voices of the demo it was made from. */
export function templateOf(board: Board): Board {
  const { filmed: _, samples: __, ...rest } = board;
  return {
    ...rest,
    scenes: board.scenes.map((s) => ({
      ...s,
      step: null,
      other: null,
      focus: null,
      cards: [],
      voice: null,
      typed: '',
      ...(ofDemo(s) ? { text: '', note: '', number: '' } : {}),
    })),
  };
}

/** A storyboard in the order and style of a template. No screen that was in it is lost. */
export function fromTemplate(template: Board, board: Board): Board {
  const waiting = [...board.scenes];
  const take = (kind: Scene['kind']) => {
    const i = waiting.findIndex((s) => s.kind === kind);
    return i < 0 ? null : waiting.splice(i, 1)[0]!;
  };
  const scenes: Scene[] = [];
  for (const like of template.scenes) {
    const mine = take(like.kind);
    if (mine)
      scenes.push({
        ...mine,
        // Its own way to be shown, unless that needs a place somebody has to choose.
        ...(like.kind === 'screen' && mine.shot !== 'type' ? { shot: like.shot } : {}),
        seconds: like.seconds,
        button: mine.button || like.button,
        images: mine.images.length ? mine.images : like.images,
      });
    else if (!ofDemo(like)) scenes.push(newScene(like.kind, { ...like, id: sceneId() }));
  }
  const end = scenes.at(-1)?.kind === 'end' ? scenes.length - 1 : scenes.length;
  scenes.splice(end, 0, ...waiting);
  return { ...board, look: template.look, scenes };
}
