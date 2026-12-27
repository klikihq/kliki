/** People a video is made for. */
export type Person = { name: string; company: string };
export const MOST_PEOPLE = 50;

/** One person per line: "name, company", as copied from a table or written by hand. */
export function readPeople(text: string): Person[] {
  const seen = new Set<string>();
  return text.split('\n').flatMap((line) => {
    const cells = cellsOf(line);
    const [name = '', company = ''] = cells.map((c) => c.trim().slice(0, 80));
    const key = `${name}\n${company}`.toLowerCase();
    // The first line of a table often says what is in it.
    if ((!name && !company) || /^(first )?name\ncompany$/.test(key) || seen.has(key)) return [];
    seen.add(key);
    return [{ name, company }];
  });
}

function cellsOf(line: string): string[] {
  const mark = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"' && quoted && line[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (c === '"' && (quoted || !cell.trim())) quoted = !quoted;
    else if (c === mark && !quoted) {
      cells.push(cell);
      cell = '';
    } else cell += c;
  }
  return [...cells, cell];
}

const plain = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** The logo named after a company: "Acme Ltd" finds "acme-ltd.png", and "acme.png" too. */
export function logoFor<T extends { name: string }>(person: Person, files: T[]): T | null {
  const company = plain(person.company);
  if (!company) return null;
  const named = files.map((file) => ({ file, name: plain(file.name.replace(/\.[^.]+$/, '')) }));
  const exact = named.find((f) => f.name === company);
  if (exact) return exact.file;
  const near = named.filter((f) => f.name.length >= 3 && company.startsWith(f.name));
  // The longest is the most certain: "acmelabs" before "acme".
  return near.sort((a, b) => b.name.length - a.name.length)[0]?.file ?? null;
}

/** Names for files, each only once. */
export function fileNames(title: string, people: Person[]): string[] {
  const used = new Set<string>();
  return people.map((p) => {
    const base =
      [title, p.company || p.name, p.company && p.name]
        .filter(Boolean)
        .join(' - ')
        .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100) || 'video';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}
