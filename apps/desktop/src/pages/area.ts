import type { PercentRect } from '../shared/ipc';
import { t } from '../shared/text';
import { asker, h } from './common';

const ask = asker<'area'>();
const box = h('div', { className: 'drawn' });
const hint = h('p', { className: 'hint', role: 'status' }, t('desktop.areaHint'));
document.body.className = 'area';
document.title = t('desktop.area');
document.body.append(box, hint);

let from: { x: number; y: number } | null = null;
const between = (e: PointerEvent): PercentRect => {
  // The pointer can leave the monitor while drawing.
  const x = Math.min(innerWidth, Math.max(0, e.clientX));
  const y = Math.min(innerHeight, Math.max(0, e.clientY));
  return {
    x: (Math.min(from!.x, x) / innerWidth) * 100,
    y: (Math.min(from!.y, y) / innerHeight) * 100,
    w: (Math.abs(x - from!.x) / innerWidth) * 100,
    h: (Math.abs(y - from!.y) / innerHeight) * 100,
  };
};
addEventListener('pointerdown', (e) => {
  document.body.setPointerCapture(e.pointerId);
  from = { x: e.clientX, y: e.clientY };
});
addEventListener('pointermove', (e) => {
  if (!from) return;
  const r = between(e);
  hint.hidden = true;
  Object.assign(box.style, {
    left: `${r.x}%`,
    top: `${r.y}%`,
    width: `${r.w}%`,
    height: `${r.h}%`,
  });
});
addEventListener('pointerup', (e) => {
  if (!from) return;
  const area = between(e);
  from = null;
  // A click, or something too small to show anything.
  if ((area.w / 100) * innerWidth < 60 || (area.h / 100) * innerHeight < 40) {
    box.removeAttribute('style');
    hint.hidden = false;
    return;
  }
  void ask('area', { area });
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') void ask('area', { area: null });
});
