/**
 * Decides whether pressing something could do harm. Works on what the browser
 * says about the element, never on what the AI says about it. Errs towards
 * asking: a question costs a moment, a sent message can't be taken back.
 */
import type { Risk } from './plan';

/** What the browser knows about an element. See `readFacts`. */
export type Facts = {
  role: string;
  name: string;
  tag: string;
  type: string;
  autocomplete: string;
  /** id, name and placeholder, to recognise card fields without autocomplete. */
  hints: string;
  /** The form around it has card fields. */
  payment: boolean;
  /** Text of the dialog it is in, or ''. */
  dialog: string;
  /** Main heading and path, to recognise a settings page. */
  heading: string;
  path: string;
  /** The page's language, such as "en", or ''. */
  lang: string;
  /** Goes to another page with a plain link. */
  link: boolean;
  /** Sends the form it is in. */
  submits?: boolean;
};

export type Verdict = {
  risk: Risk | null;
  /** Never done, whatever was approved. */
  never: 'payment' | 'password' | 'code' | null;
};

/** Languages the word lists below cover. */
const LANGUAGES = new Set(['', 'en', 'es', 'fr', 'de', 'pt', 'it', 'nl', 'hi']);

const words = (list: string) =>
  new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${list})(?![\\p{L}\\p{M}\\p{N}])`, 'iu');

// English | Spanish | French | German | Portuguese | Italian | Dutch | Hindi
const RISKY: [Exclude<Risk, 'unclear' | 'settings'>, RegExp][] = [
  [
    'pay',
    words(
      'pay|pay now|donate|transfer|withdraw|refund|charge|top up|pagar|pague|payer|régler|bezahlen|zahlen|überweisen|paga|paghi|betalen|betaal|भुगतान(?: करें)?',
    ),
  ],
  [
    'buy',
    words(
      "buy|purchase|(?:place|complete|confirm|submit) (?:your |my |the )?order|order now|check ?out|subscribe|upgrade|renew|start (?:my |your |free )*trial|comprar|compra ahora|suscribirse|acheter|commander|s’abonner|s'abonner|kaufen|bestellen|abonnieren|assinar|acquista|ordina|abbonati|kopen|koop|bestel|खरीदें",
    ),
  ],
  [
    'delete',
    words(
      'delete|remove|erase|clear all|discard|trash|archive|destroy|empty|deactivate|disable account|close account|unsubscribe|revoke|disconnect|uninstall|reset|cancel (?:my |your |the )?(?:plan|subscription|order|account|booking)|terminate|eliminar|borrar|quitar|supprimer|effacer|retirer|löschen|entfernen|kündigen|excluir|apagar|remover|elimina|cancella|rimuovi|verwijder(?:en)?|wissen|हटाएं|हटाएँ|मिटाएं',
    ),
  ],
  [
    'invite',
    words(
      'invite|share|add (?:a |new )?(?:member|user|teammate|colleague|people|person)s?|grant access|invitar|compartir|inviter|partager|einladen|teilen|convidar|compartilhar|invita|condividi|uitnodigen|delen|आमंत्रित करें|साझा करें',
    ),
  ],
  [
    'publish',
    words(
      'publish|go live|deploy|release|make public|tweet|publicar|publier|veröffentlichen|pubblica|publiceren|प्रकाशित करें',
    ),
  ],
  [
    'send',
    words(
      'send|send now|resend|broadcast|launch|schedule|post|forward|start campaign|call now|enviar|programar|envoyer|planifier|senden|absenden|abschicken|planen|agendar|invia|programma|verzenden|versturen|verstuur|stuur|भेजें|भेजो',
    ),
  ],
];

/** Yes-buttons. What they do depends on the question. */
const CONFIRM = words(
  "ok|okay|yes|confirm|submit|agree|accept|approve|proceed|i understand|do it|sí|aceptar|confirmar|oui|confirmer|valider|d'accord|ja|bestätigen|sim|aceitar|sì|conferma|bevestig(?:en)?|हाँ|हां|ठीक है|पुष्टि करें",
);
const HARMLESS_IN_DIALOG = words(
  'cancel|close|keep|no|back|go back|not now|dismiss|cancelar|cerrar|annuler|fermer|abbrechen|schließen|fechar|annulla|chiudi|annuleren|sluiten|रद्द करें|बंद करें',
);
const CHANGES_SETTINGS = words(
  'save|save changes|update|apply|enable|disable|turn on|turn off|activate|connect|generate|regenerate|change|guardar|actualizar|activar|enregistrer|mettre à jour|activer|speichern|aktualisieren|aktivieren|salvar|atualizar|ativar|salva|aggiorna|attiva|opslaan|bijwerken|सहेजें|सेव करें',
);
const SETTINGS_PAGE = words(
  'settings?|preferences?|account|profile|billing|security|admin|configuration|integrations?|permissions?|ajustes|configuración|paramètres|réglages|einstellungen|configurações|impostazioni|instellingen|सेटिंग्स?|सेटिंग',
);

const CARD_FIELD =
  /card.?(?:number|no\b|num)|cardnumber|cc-|\bcvc\b|\bcvv\b|\bcsc\b|security.?code|expir(?:y|ation)|\biban\b|sort.?code|routing.?number|account.?number/i;
const CODE_FIELD = /one-time-code|\botp\b|\b2fa\b|verification.?code|auth(?:entication)?.?code/i;
const PASSWORD_FIELD = /password|passcode|passwort|contraseña|mot de passe|\bpin\b/i;

const FIELD_ROLES = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox']);

/** Why a field must never be filled in, or null. */
export function neverTyped(facts: Facts): Verdict['never'] {
  const about = `${facts.autocomplete} ${facts.hints} ${facts.name}`;
  if (facts.type === 'password' || PASSWORD_FIELD.test(about)) return 'password';
  if (CODE_FIELD.test(about)) return 'code';
  if (CARD_FIELD.test(about)) return 'payment';
  return null;
}

export function riskInText(text: string): Risk | null {
  return RISKY.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

/** "deletes", "removed" and "sends" as "delete", "remove" and "send". Only for whole sentences. */
const baseWords = (text: string) => text.replace(/(\p{L}{3,})(?:s|d)(?!\p{L})/gu, '$1');

const LEAVES = words(
  'log ?out|sign ?out|cerrar sesión|déconnexion|se déconnecter|abmelden|ausloggen|terminar sessão|sair|esci|uitloggen|afmelden|लॉग ?आउट',
);
const ONLY_LOOKS = new Set(['link', 'button', 'tab', 'menuitem', 'treeitem', '']);

/**
 * Whether something may be pressed while only looking around, before anybody approved
 * anything: links, tabs, menus, and buttons that seem to open something. Stricter than
 * `judge`, because there is nobody to ask: what is in doubt is left alone.
 */
export function mayLook(facts: Facts): boolean {
  if (!ONLY_LOOKS.has(facts.role) || facts.submits || LEAVES.test(facts.name)) return false;
  const { risk } = judge(facts);
  if (!risk) return true;
  // A page called "Broadcast" or "Billing" may be opened. A link that deletes may not.
  return facts.link && risk !== 'delete';
}

const READS = new Set(
  'get search query list find filter fetch read load lookup token refresh session auth login track event events analytics collect metrics telemetry log logs'.split(
    ' ',
  ),
);
const CHANGES = new Set(
  'create insert add save update edit delete remove send publish invite import duplicate copy upload pay checkout submit'.split(
    ' ',
  ),
);

/**
 * Whether a request would change something. While looking around such requests are
 * stopped: some buttons make a new item right away instead of opening a form.
 * `pressed`: a button was just pressed. Apps also load their pages with POST.
 */
export function wouldChange(
  request: { method: string; url: string; body: string | null },
  pressed: boolean,
): boolean {
  const { method, url, body } = request;
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
  if (method !== 'POST') return true;
  const path = new URL(url).pathname;
  if (/graphql/i.test(path)) return /"query"\s*:\s*"\s*mutation\b|^\s*mutation\b/.test(body ?? '');
  // Whole words only: "newsletter" isn't "new". Also in names such as "createContact".
  const said = path
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
  if (said.some((word) => CHANGES.has(word))) return true;
  return pressed && !said.some((word) => READS.has(word));
}

/** What pressing it could do. */
export function judge(facts: Facts): Verdict {
  if (FIELD_ROLES.has(facts.role) && facts.tag !== 'SELECT') {
    // Clicking into a field does nothing by itself.
    return { risk: null, never: neverTyped(facts) };
  }
  const { name } = facts;
  const settingsPage =
    SETTINGS_PAGE.test(facts.heading) || SETTINGS_PAGE.test(facts.path.replace(/[/_-]/g, ' '));
  const plain = facts.link || ['tab', 'option', 'radio'].includes(facts.role);

  let risk = riskInText(name);
  if (!risk && facts.payment && !facts.link) risk = 'pay';
  if (!risk && facts.dialog && !plain && !HARMLESS_IN_DIALOG.test(name)) {
    // "Yes" under "This deletes the contact" deletes the contact.
    risk = riskInText(facts.dialog) ?? riskInText(baseWords(facts.dialog));
  }
  if (!risk && CONFIRM.test(name) && !facts.link) risk = 'unclear';
  if (!risk && settingsPage && !plain)
    if (CHANGES_SETTINGS.test(name) || facts.role === 'switch' || facts.type === 'submit')
      risk = 'settings';
  if (!risk && !plain) {
    // A picture-only button without a name, or a language we have no words for.
    const unreadable = !/\p{L}/u.test(name);
    const unknownLanguage =
      !LANGUAGES.has(facts.lang.toLowerCase().split('-')[0]!) ||
      /[^\P{L}\p{Script=Latin}\p{Script=Devanagari}]/u.test(name);
    if (unreadable || unknownLanguage) risk = 'unclear';
  }
  return { risk, never: null };
}
