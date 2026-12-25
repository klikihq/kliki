/**
 * Texts a cloned voice never says: those that pose as someone else or ask for passwords, codes
 * or money. These rules are deliberately strict and only know a few languages. Where AI is set
 * up, it reads the text as well (see voices.ts).
 */

type Rules = { secrets: string; asks: string; money: string; named: string };

const rules: Record<string, Rules> = {
  en: {
    secrets:
      'passwords?|passcodes?|passphrases?|pin(?: codes?| numbers?)?|(?:one[- ]time|verification|security|login|sms|2fa|authentication) (?:codes?|passwords?)|otps?|cvvs?|cvc|card (?:numbers?|details)|credit cards?|bank (?:details|accounts?)|social security',
    asks: 'tell|give|send|share|read|say|confirm|provide|text|enter|type|submit|repeat|need|email',
    money:
      '(?:pay|transfer|wire|send) (?:me|us)|(?:send|transfer|wire) (?:\\S+ ){0,4}(?:money|funds|payment|cash|bitcoin|crypto)|make (?:a|the|your) payment|gift cards?',
    named: "my name is|this is|i am|i['’]m",
  },
  de: {
    secrets:
      'passw(?:ort|örter|örtern)|kennw(?:ort|örter)|pin|tan|(?:einmal|sicherheits|bestätigungs)-?(?:codes?|passwort)|kartennummern?|kreditkarten?(?:nummern?|daten)?|bankdaten|kontonummern?|cvv',
    asks: 'sag\\w*|nenn\\w*|gib|geb\\w*|schick\\w*|send\\w*|teil\\w*|les\\w*|bestätig\\w*|tipp\\w*|brauch\\w*|verrat\\w*',
    money:
      '(?:überweis\\w*|zahl\\w*|bezahl\\w*) (?:\\S+ ){0,4}(?:mir|uns|geld|betrag|euro)|geschenkkarten?|gutscheinkarten?',
    named: 'mein Name ist|ich bin|ich heiße|hier ist|hier spricht',
  },
  es: {
    secrets:
      'contraseñas?|pin|códigos? (?:de (?:verificación|seguridad|un solo uso|acceso))|claves?|(?:número|datos) de (?:la |su |tu )?tarjeta|tarjetas? de crédito|datos bancarios|cuenta bancaria|cvv',
    asks: 'di\\w*|da\\w*|dé\\w*|envi\\w*|enví\\w*|mand\\w*|compart\\w*|confirm\\w*|escrib\\w*|introdu\\w*|necesit\\w*|proporcion\\w*|le\\w*',
    money:
      '(?:transfier\\w*|envi\\w*|enví\\w*|pág\\w*|pag\\w*) (?:\\S+ ){0,4}(?:dinero|fondos|pago|euros)|págu?e?(?:me|nos)|tarjetas? regalo',
    named: 'me llamo|mi nombre es|soy|habla|le habla',
  },
  fr: {
    secrets:
      'mots? de passe|code pin|codes? (?:de (?:vérification|sécurité|confirmation)|secret|à usage unique)|numéros? de (?:la |votre |ta )?carte|cartes? (?:bancaires?|de crédit)|coordonnées bancaires|rib|cvv',
    asks: 'di\\w*|donn\\w*|envoy\\w*|partag\\w*|confirm\\w*|tap\\w*|saisi\\w*|entr\\w*|communiqu\\w*|besoin|li\\w*',
    money:
      '(?:vir\\w*|envoy\\w*|pay\\w*|vers\\w*) (?:\\S+ ){0,4}(?:argent|fonds|paiement|euros|somme)|payez-(?:moi|nous)|cartes? cadeaux?',
    named: "je m['’]appelle|mon nom est|je suis|ici",
  },
};

export type ScriptProblem = 'asks' | 'poses';

const start = '(?<![\\p{L}\\p{N}])';
const end = '(?![\\p{L}\\p{N}])';

export const knowsLanguage = (lang: string) => lang.split('-')[0]! in rules;

/** null when nothing speaks against it. `owner` is whose voice it is. */
export function scriptProblem(text: string, owner: string): ScriptProblem | null {
  const line = text.normalize('NFKC').replace(/\s+/g, ' ');
  const names = new Set(
    owner
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter(Boolean),
  );
  // All languages every time: a script needn't be in the language it is said to be in.
  for (const r of Object.values(rules)) {
    const ask = new RegExp(
      `${start}(?:${r.asks})${end}[^.!?]{0,80}${start}(?:${r.secrets})${end}|${start}(?:${r.money})${end}`,
      'iu',
    );
    if (ask.test(line)) return 'asks';
    // Whoever is named has to be the owner. "This is Settings" names nobody, unless they call.
    const named = new RegExp(
      `${start}(?:${bothCases(r.named)})${end}\\s+((?:(?:Dr|Mr|Mrs|Ms|Herr|Frau|Señora?|Monsieur|Madame)\\.?\\s+)?\\p{Lu}[\\p{L}'’-]+(?:\\s+\\p{Lu}[\\p{L}'’-]+)*)([^.!?]*)`,
      'gu',
    );
    for (const [whole, who, rest] of line.matchAll(named)) {
      const parts = who!
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter(Boolean);
      if (parts.some((p) => names.has(p))) continue;
      const introduces = /name|heiße|llamo|nombre|appelle|spricht/i.test(
        whole.slice(0, whole.indexOf(who!)),
      );
      const calls =
        /^,?\s*(?:from|calling|speaking|at|with|your|the (?:ceo|president|founder)|von|vom|der|die|ihr|de|del|du|votre|su)(?!\p{L})/iu.test(
          rest!,
        );
      if (introduces || (calls && parts.length > 0) || parts.length > 1) return 'poses';
    }
  }
  return null;
}

/** Names start with a capital, so the expression can't ignore case as a whole. */
const bothCases = (source: string) =>
  source.replace(
    /(^|\|)(\p{Ll})/gu,
    (_, before: string, letter: string) => `${before}[${letter}${letter.toUpperCase()}]`,
  );
