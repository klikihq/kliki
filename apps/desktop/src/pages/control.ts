import type { ControlState } from '../shared/ipc';
import { t } from '../shared/text';
import { asker, h } from './common';

const ask = asker<'control'>();
const root = document.getElementById('app')!;
const act = (action: 'pause' | 'resume' | 'undo' | 'capture' | 'finish' | 'cancel') => () =>
  void ask('control', { action });

function show(state: ControlState) {
  root.replaceChildren(
    h('span', { className: state.paused ? 'dot off' : 'dot' }),
    h(
      'span',
      { className: 'count', role: 'status' },
      state.notice ?? t('extension.count', { count: state.count }),
    ),
    h(
      'button',
      {
        onclick: act(state.paused ? 'resume' : 'pause'),
        title: state.shortcuts.pause,
      },
      t(state.paused ? 'extension.resume' : 'extension.pause'),
    ),
    h(
      'button',
      { onclick: act('undo'), disabled: !state.count, title: state.shortcuts.undo },
      t('extension.undo'),
    ),
    h('button', { onclick: act('cancel') }, t('extension.cancel')),
    h(
      'button',
      { className: 'main', onclick: act('finish'), title: state.shortcuts.finish },
      t('extension.finish'),
    ),
  );
}
document.title = t('extension.recording');
window.app.on('state', (state) => show(state as ControlState));
void ask('state').then(show);
