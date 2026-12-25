/** A document whose pages are pictures. Small enough to write by hand. */
export type PdfPage = { jpeg: Uint8Array; width: number; height: number };

const ascii = (text: string) => new TextEncoder().encode(text);

/** Any text, as PDF wants it: UTF-16 with a mark in front, in hex. */
const pdfText = (text: string) =>
  `<feff${Array.from({ length: text.length }, (_, i) =>
    text.charCodeAt(i).toString(16).padStart(4, '0'),
  ).join('')}>`;

/** `width` is that of every page, in points. */
export function writePdf(pages: PdfPage[], title: string, language: string, width = 842): Blob {
  const parts: Uint8Array[] = [];
  const places: number[] = [];
  let at = 0;
  const put = (chunk: Uint8Array | string) => {
    const data = typeof chunk === 'string' ? ascii(chunk) : chunk;
    parts.push(data);
    at += data.length;
  };
  const object = (body: () => void) => {
    places.push(at);
    put(`${places.length} 0 obj\n`);
    body();
    put('\nendobj\n');
  };
  put('%PDF-1.7\n%\u00e2\u00e3\n');
  // 1 catalog, 2 pages, 3 information, then three objects for each page.
  const tag = language.replace(/[^A-Za-z0-9-]/g, '');
  object(() =>
    put(
      `<< /Type /Catalog /Pages 2 0 R /Lang (${tag}) /ViewerPreferences << /DisplayDocTitle true >> >>`,
    ),
  );
  object(() =>
    put(
      `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`,
    ),
  );
  object(() => put(`<< /Title ${pdfText(title)} >>`));
  for (const [i, page] of pages.entries()) {
    const height = Math.round((width * page.height * 100) / page.width) / 100;
    const n = 4 + i * 3;
    object(() =>
      put(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${n + 1} 0 R /Resources << /XObject << /P ${n + 2} 0 R >> >> >>`,
      ),
    );
    const draw = `q ${width} 0 0 ${height} 0 0 cm /P Do Q`;
    object(() => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(() => {
      put(
        `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      );
      put(page.jpeg);
      put('\nendstream');
    });
  }
  const table = at;
  put(
    `xref\n0 ${places.length + 1}\n0000000000 65535 f \n${places.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`,
  );
  put(
    `trailer\n<< /Size ${places.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`,
  );
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
