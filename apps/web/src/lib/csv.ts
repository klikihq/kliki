/** Text for spreadsheets. */

export type Cell = string | number | boolean | null | undefined;

/**
 * One cell. Text that a spreadsheet would run as a formula gets a leading
 * apostrophe, which spreadsheets show as plain text.
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  const safe = /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const csvRow = (cells: Cell[]): string => `${cells.map(csvCell).join(',')}\r\n`;

/** Sends rows as they are read, so a large export doesn't have to fit in memory. */
export function csvResponse(name: string, rows: AsyncGenerator<Cell[]>): Response {
  const encoder = new TextEncoder();
  let first = true;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await rows.next();
      if (done) return controller.close();
      // The mark at the start makes Excel read accents correctly.
      controller.enqueue(encoder.encode((first ? '\uFEFF' : '') + csvRow(value)));
      first = false;
    },
    async cancel() {
      await rows.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
