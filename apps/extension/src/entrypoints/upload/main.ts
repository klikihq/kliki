import '../../lib/ui.css';
import { ApiError, getAccount } from '../../lib/api';
import { deleteRecording, getRecording, stepsOf } from '../../lib/store';
import { t } from '../../lib/text';
import { ask, h } from '../../lib/ui';
import { uploadRecording } from '../../lib/upload';

/** Sends a finished recording, then opens it in the editor. */

const app = document.getElementById('app')!;
app.className = 'page';
document.title = t('extension.uploadTitle');
const id = new URLSearchParams(location.search).get('id') ?? '';

const heading = h('h1', {}, t('extension.uploadTitle'));
const status = h('p', { role: 'status' });
const bar = h('progress', { max: 1, value: 0 });
const extra = h('div');
app.append(heading, status, bar, extra);

let busy = false;
window.addEventListener('beforeunload', (event) => {
  if (busy) event.preventDefault();
});

async function start() {
  extra.replaceChildren();
  bar.hidden = false;
  const recording = await getRecording(id);
  const steps = recording ? await stepsOf(id) : [];
  if (!recording || !steps.length) {
    bar.hidden = true;
    status.textContent = t('extension.uploadGone');
    return;
  }
  const account = await getAccount();
  if (account?.server !== recording.server) return problem('signed_out', recording.server);

  busy = true;
  try {
    const url = await uploadRecording(recording, steps, account.token, (p) => {
      bar.max = p.total;
      bar.value = p.sent;
      status.textContent = p.waiting
        ? t('extension.uploadWaiting')
        : t('extension.uploadProgress', { done: p.sent, total: p.total });
    });
    await deleteRecording(id);
    busy = false;
    const unsure = steps.flatMap((s, i) => (s.uncertain ? [i + 1] : []));
    if (!unsure.length) {
      status.textContent = t('extension.uploadDone');
      location.replace(url);
      return;
    }
    heading.textContent = t('extension.uploadDone');
    bar.hidden = true;
    status.textContent = t('extension.uploadCheck', { steps: unsure.join(', ') });
    extra.replaceChildren(h('a', { className: 'button main', href: url }, t('extension.openDemo')));
  } catch (error) {
    busy = false;
    problem(error instanceof ApiError ? error.code : 'failed', recording.server);
  }
}

/** Nothing is deleted on a problem, so it can always be tried again. */
function problem(code: string, server: string) {
  bar.hidden = true;
  if (code === 'signed_out') {
    status.textContent = t('extension.uploadSignedOut');
    extra.replaceChildren(
      h(
        'button',
        {
          className: 'main',
          onclick: () =>
            void ask({ t: 'connect', server }).then(start, () => problem('signed_out', server)),
        },
        t('extension.connect'),
      ),
    );
    return;
  }
  status.textContent = t(
    code === 'not_found' || code === 'forbidden'
      ? 'extension.uploadNoAccess'
      : 'extension.uploadFailed',
  );
  extra.replaceChildren(
    h('button', { className: 'main', onclick: () => void start() }, t('errors.retry')),
  );
}

void start();
