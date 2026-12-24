/** Forms inside a demo. Built once per place, so answers survive going back and forth. */
import { fill } from './layout';
import type { FormProblem, FormResult, PlayerForm, PlayerLabels } from './types';

export type FormHandle = {
  node: HTMLElement;
  readonly sent: boolean;
  /** Moves to the first thing still to fill in. */
  focus(): void;
};

/** A form that was sent before the viewer changed the language. */
export function sentForm(labels: PlayerLabels): FormHandle {
  const node = document.createElement('p');
  node.className = 'kp-fields-title';
  node.textContent = labels.sent;
  return { node, sent: true, focus() {} };
}

export function buildForm(
  form: PlayerForm,
  labels: PlayerLabels,
  preview: boolean,
  submit: (answers: Record<string, string | boolean>) => Promise<FormResult>,
  onSent: (variables: Record<string, string>) => void,
): FormHandle {
  const uid = `kp-${Math.random().toString(36).slice(2, 8)}`;
  const node = document.createElement('form');
  node.className = 'kp-fields';
  node.noValidate = true; // Our own messages, in the demo's language.
  let sent = false;

  if (form.title) {
    const title = document.createElement('p');
    title.className = 'kp-fields-title';
    title.id = `${uid}-title`;
    title.textContent = form.title;
    node.setAttribute('aria-labelledby', title.id);
    node.append(title);
  } else node.setAttribute('aria-label', labels.form);

  type Control = HTMLInputElement | HTMLSelectElement;
  const controls = form.fields.map((field, i) => {
    const id = `${uid}-${i}`;
    const row = document.createElement('div');
    row.className = 'kp-field';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent =
      field.required || field.type === 'consent'
        ? field.label
        : fill(labels.optional, { label: field.label });
    let control: Control;
    if (field.type === 'choice') {
      control = document.createElement('select');
      control.append(new Option(labels.choose, ''));
      field.options.forEach((option, n) =>
        (control as HTMLSelectElement).append(new Option(option, field.values?.[n] ?? option)),
      );
    } else {
      control = document.createElement('input');
      control.type = { text: 'text', email: 'email', phone: 'tel', consent: 'checkbox' }[
        field.type
      ];
      if (field.type === 'email') control.autocomplete = 'email';
      if (field.type === 'phone') control.autocomplete = 'tel';
      if (field.type !== 'consent') control.maxLength = 500;
    }
    control.id = id;
    if (field.required) control.setAttribute('aria-required', 'true');
    const error = document.createElement('p');
    error.className = 'kp-field-error';
    error.id = `${id}-error`;
    error.hidden = true;
    if (field.type === 'consent') row.classList.add('kp-field--check');
    row.append(...(field.type === 'consent' ? [control, label] : [label, control]), error);
    node.append(row);
    return { field, control, error };
  });

  const message = document.createElement('p');
  message.className = 'kp-field-error';
  message.setAttribute('role', 'alert');
  message.hidden = true;
  const button = document.createElement('button');
  button.type = 'submit';
  button.className = 'kp-btn';
  button.textContent = form.submitText || labels.send;
  node.append(message, button);
  if (preview) {
    const note = document.createElement('p');
    note.className = 'kp-fields-note';
    note.textContent = labels.previewForm;
    node.append(note);
  }

  const value = (c: (typeof controls)[number]) =>
    c.field.type === 'consent' ? (c.control as HTMLInputElement).checked : c.control.value.trim();

  function show(problems: Record<string, FormProblem>) {
    let first: Control | null = null;
    for (const { field, control, error } of controls) {
      const problem = problems[field.id];
      error.hidden = !problem;
      error.textContent = problem ? labels.problems[problem] : '';
      if (problem) {
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute('aria-describedby', error.id);
        first ??= control;
      } else {
        control.removeAttribute('aria-invalid');
        control.removeAttribute('aria-describedby');
      }
    }
    first?.focus();
  }

  node.addEventListener('submit', (event) => {
    event.preventDefault();
    if (sent || button.disabled) return;
    const missing: Record<string, FormProblem> = {};
    for (const c of controls) if (c.field.required && !value(c)) missing[c.field.id] = 'required';
    message.hidden = true;
    show(missing);
    if (Object.keys(missing).length) return;
    button.disabled = true;
    button.textContent = labels.sending;
    void submit(Object.fromEntries(controls.map((c) => [c.field.id, value(c)])))
      .catch((): FormResult => ({ ok: false }))
      .then((result) => {
        button.disabled = false;
        button.textContent = form.submitText || labels.send;
        if (!result.ok) {
          if (result.problems) show(result.problems);
          else {
            message.textContent = labels.sendFailed;
            message.hidden = false;
          }
          return;
        }
        sent = true;
        const thanks = document.createElement('p');
        thanks.className = 'kp-fields-title';
        thanks.setAttribute('role', 'status');
        thanks.textContent = labels.sent;
        const variables: Record<string, string> = {};
        for (const c of controls) {
          const given = value(c);
          if (c.field.variable && typeof given === 'string' && given)
            variables[c.field.variable] = given;
        }
        node.replaceChildren(thanks);
        onSent(variables);
      });
  });

  return {
    node,
    get sent() {
      return sent;
    },
    focus() {
      (controls.find((c) => c.field.required && !value(c)) ?? controls[0])?.control.focus();
    },
  };
}
