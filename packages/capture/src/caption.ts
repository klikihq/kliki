import type { RecordedAction } from '@kliki/schema';

const FIELD_ROLES = new Set(['textbox', 'searchbox', 'spinbutton']);

/**
 * A first caption from the element's name and role, without AI. English for
 * now: it becomes the demo's own text, which the author edits.
 */
export function suggestCaption(action: RecordedAction, label: string, role: string): string {
  if (action === 'manual') return '';
  let name = label.trim();
  while (name.endsWith(':') || name.endsWith('*')) name = name.slice(0, -1);
  name = name.trimEnd();
  if (action === 'double_click') return name ? `Double-click ${name}.` : 'Double-click here.';
  if (action === 'right_click') return name ? `Right-click ${name}.` : 'Right-click here.';
  if (FIELD_ROLES.has(role)) return name ? `Click the ${name} field.` : 'Click this field.';
  if (role === 'combobox' || role === 'listbox')
    return name ? `Open the ${name} list.` : 'Open this list.';
  if (!name) return 'Click here.';
  switch (role) {
    case 'checkbox':
    case 'radio':
    case 'option':
      return `Select ${name}.`;
    case 'switch':
      return `Switch ${name}.`;
    case 'tab':
      return `Open the ${name} tab.`;
    default:
      return `Click ${name}.`;
  }
}
