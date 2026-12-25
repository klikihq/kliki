import { randomInt } from 'node:crypto';

/**
 * What someone reads aloud to have their own voice made, and whether they did. The sentences are
 * chosen at random each time, so a recording made for something else doesn't fit. The same
 * recording is what the voice is made from.
 */

const texts = {
  en: {
    sentences: [
      'The morning train was late, so we drank a second cup of tea on the platform.',
      'My neighbour grows tomatoes on the balcony and gives away more than she eats.',
      'After the storm the street smelled of wet leaves and fresh bread.',
      'We painted the kitchen yellow because the winter felt far too long.',
      'A small dog waited outside the library until the last visitor had left.',
      'The map was old, but the bridge was exactly where it said it would be.',
      'He folded the letter twice and put it back into the blue envelope.',
      'On Sundays the market closes early and the square becomes quiet.',
      'She learned to play the piano in a room without any heating.',
      'The children built a boat from paper and watched it float away.',
      'Nobody remembers who planted the oak tree behind the school.',
      'I left my umbrella at the office on the only rainy day this month.',
      'The shop sells candles, buttons and very good chocolate cake.',
      'From the top of the hill you can see both the harbour and the mountains.',
    ],
    words:
      'river lamp garden window silver basket thunder pencil island velvet copper ladder meadow button harvest candle winter mirror orange pillow rocket saddle ticket violin walnut anchor blanket cherry desert feather',
  },
  de: {
    sentences: [
      'Der Zug kam zu spät, also tranken wir auf dem Bahnsteig noch einen Tee.',
      'Meine Nachbarin zieht Tomaten auf dem Balkon und verschenkt die meisten.',
      'Nach dem Gewitter roch die Straße nach nassem Laub und frischem Brot.',
      'Wir haben die Küche gelb gestrichen, weil uns der Winter zu lang war.',
      'Ein kleiner Hund wartete vor der Bücherei, bis der letzte Besucher ging.',
      'Die Karte war alt, aber die Brücke stand genau dort, wo sie sein sollte.',
      'Er faltete den Brief zweimal und steckte ihn zurück in den Umschlag.',
      'Am Sonntag schließt der Markt früh und der Platz wird ganz still.',
      'Sie lernte Klavier in einem Zimmer ohne Heizung.',
      'Die Kinder bauten ein Boot aus Papier und sahen ihm lange nach.',
      'Niemand weiß mehr, wer die Eiche hinter der Schule gepflanzt hat.',
      'Der Laden verkauft Kerzen, Knöpfe und sehr guten Schokoladenkuchen.',
    ],
    words:
      'Fluss Lampe Garten Fenster Silber Korb Donner Bleistift Insel Samt Kupfer Leiter Wiese Knopf Ernte Kerze Winter Spiegel Orange Kissen Rakete Sattel Geige Anker Decke Kirsche Feder Teller Schlüssel Wolke',
  },
  es: {
    sentences: [
      'El tren llegó tarde, así que tomamos otro té en el andén.',
      'Mi vecina cultiva tomates en el balcón y regala casi todos.',
      'Después de la tormenta la calle olía a hojas mojadas y pan fresco.',
      'Pintamos la cocina de amarillo porque el invierno era demasiado largo.',
      'Un perro pequeño esperó frente a la biblioteca hasta que salió el último visitante.',
      'El mapa era viejo, pero el puente estaba justo donde debía estar.',
      'Dobló la carta dos veces y la guardó de nuevo en el sobre azul.',
      'Los domingos el mercado cierra temprano y la plaza queda en silencio.',
      'Aprendió a tocar el piano en una habitación sin calefacción.',
      'Los niños hicieron un barco de papel y lo miraron alejarse.',
      'Nadie recuerda quién plantó el roble detrás de la escuela.',
      'La tienda vende velas, botones y un pastel de chocolate muy bueno.',
    ],
    words:
      'río lámpara jardín ventana plata cesta trueno lápiz isla cobre escalera prado botón cosecha vela invierno espejo naranja almohada cohete billete violín nuez ancla manta cereza desierto pluma llave nube',
  },
  fr: {
    sentences: [
      'Le train était en retard, alors nous avons repris un thé sur le quai.',
      'Ma voisine cultive des tomates sur le balcon et en donne la plupart.',
      'Après la tempête, la rue sentait les feuilles mouillées et le pain frais.',
      'Nous avons peint la cuisine en jaune parce que cet hiver était trop long.',
      'Un petit chien attendait devant la bibliothèque le départ du dernier visiteur.',
      'La carte était vieille, mais le pont se trouvait exactement au bon endroit.',
      'Il a plié la lettre deux fois et la remise dans son enveloppe bleue.',
      'Le dimanche, le marché ferme tôt et la place devient silencieuse.',
      'Elle a appris le piano dans une chambre sans chauffage.',
      'Les enfants ont fait un bateau en papier et le regardaient partir.',
      'Personne ne sait plus qui a planté le chêne derrière notre école.',
      'La boutique vend des bougies, des boutons et un très bon gâteau au chocolat.',
    ],
    words:
      'rivière lampe jardin fenêtre argent panier tonnerre crayon île velours cuivre échelle prairie bouton récolte bougie hiver miroir orange oreiller fusée billet violon noix ancre couverture cerise désert plume nuage',
  },
} as const;

export type VoiceLang = keyof typeof texts;
export const voiceLangs = Object.keys(texts) as VoiceLang[];

function pick<T>(from: readonly T[], count: number): T[] {
  const rest = [...from];
  return Array.from({ length: count }, () => rest.splice(randomInt(rest.length), 1)[0]!);
}

/** Something new to read: about half a minute, with eight words nobody could guess at the end. */
export function newReading(lang: VoiceLang): { text: string; words: string[] } {
  const words = pick(texts[lang].words.split(' '), 8);
  return { words, text: `${pick(texts[lang].sentences, 7).join(' ')} ${words.join(', ')}.` };
}

const wordsOf = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How much of two texts is the same words in the same order, from 0 to 1. */
export function sameness(a: string, b: string): number {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  if (!x.length || !y.length) return 0;
  let row = new Array<number>(y.length + 1).fill(0);
  for (const word of x) {
    const next = [0];
    for (let j = 1; j <= y.length; j++)
      next.push(word === y[j - 1] ? row[j - 1]! + 1 : Math.max(row[j]!, next[j - 1]!));
    row = next;
  }
  return (2 * row[y.length]!) / (x.length + y.length);
}

/** Whether what was heard is what was shown. Hearing isn't perfect, so a few words may differ. */
export function wasRead(reading: { text: string; words: string[] }, heard: string): boolean {
  const said = new Set(wordsOf(heard));
  const random = reading.words.filter((w) => wordsOf(w).every((part) => said.has(part)));
  return sameness(reading.text, heard) >= 0.8 && random.length >= reading.words.length - 2;
}
