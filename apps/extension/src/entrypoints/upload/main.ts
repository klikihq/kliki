import '../../lib/ui.css';
import { ApiError, getAccount } from '../../lib/api';
import { makeReady } from '../../lib/pages';
import { deleteRecording, getRecording, pagesOf, stepsOf } from '../../lib/store';
import { t } from '../../lib/text';
import { ask, h } from '../../lib/ui';
import { uploadRecording, type UploadProgress } from '../../lib/upload';

/** Sends a finished recording, then opens it in the editor. */

const app = document.getElementById('app')!;
app.className = 'page';
document.title = t('extension.uploadTitle');
const id = new URLSearchParams(location.search).get('id') ?? '';

const heading = h('h1', {}, t('extension.uploadTitle'));
const status = h('p', { role: 'status' });
const bar = h('progress', { max: 1, value: 0 });
const extra = h('div');
app.append(h('img', { src: '/icons/48.png', alt: '' }), heading, status, bar, extra);
document.body.className = 'grey';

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
    status.textContent = t('extension.uploadPreparing');
    // Left over when the browser stopped the recorder while it was fetching.
    for (const page of await pagesOf(id)) await makeReady(page).catch(() => undefined);
    const lost = new Set<string>();
    const show = (p: UploadProgress) => {
      bar.max = p.total;
      bar.value = p.sent;
      status.textContent = p.waiting
        ? t('extension.uploadWaiting')
        : t('extension.uploadProgress', { done: p.sent, total: p.total });
    };
    const url = await uploadRecording(recording, steps, account.token, show, undefined, (s) =>
      lost.add(s),
    );
    await deleteRecording(id);
    busy = false;
    const unsure = steps.flatMap((s, i) => (s.uncertain ? [i + 1] : []));
    const pictures = steps.flatMap((s, i) => (lost.has(s.id) ? [i + 1] : []));
    if (!unsure.length && !pictures.length) {
      status.textContent = t('extension.uploadDone');
      location.replace(url);
      return;
    }
    heading.textContent = t('extension.uploadDone');
    bar.hidden = true;
    status.textContent = [
      unsure.length ? t('extension.uploadCheck', { steps: unsure.join(', ') }) : '',
      pictures.length ? t('extension.uploadPictures', { steps: pictures.join(', ') }) : '',
    ].join(' ');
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
