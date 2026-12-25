/**
 * The script people paste into their Google sheet. It runs at Google, not here.
 * Kept plain, because they should be able to read what they paste.
 */
export const sheetScript = (
  key: string,
) => `// Receives messages from your demos and adds each as a row.
const KEY = '${key}';

function doPost(e) {
  let message;
  try {
    message = JSON.parse(e.postData.contents);
  } catch (error) {
    return reply({ ok: false, error: 'not JSON' });
  }
  if (message.key !== KEY) return reply({ ok: false, error: 'wrong key' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return reply({ ok: false, error: 'busy' });
  try {
    const book = SpreadsheetApp.getActive();
    const sheet = book.getSheetByName('Demos') || book.insertSheet('Demos');
    const width = sheet.getLastColumn();
    const heads = width ? sheet.getRange(1, 1, 1, width).getValues()[0].map(String) : ['ID'];
    const ids = heads.indexOf('ID') + 1;
    const last = sheet.getLastRow();
    // The same message can arrive twice.
    if (ids && last > 1) {
      const known = sheet.getRange(2, ids, last - 1, 1).getValues();
      if (known.some((row) => row[0] === message.id)) return reply({ ok: true });
    }
    const values = Object.assign({ ID: message.id }, message.row);
    // New questions get new columns. Yours are left alone.
    for (const name of Object.keys(values)) if (!heads.includes(name)) heads.push(name);
    sheet.getRange(1, 1, 1, heads.length).setValues([heads.map(plain)]);
    const row = heads.map((name) => plain(name in values ? values[name] : ''));
    sheet.getRange(Math.max(last, 1) + 1, 1, 1, heads.length).setValues([row]);
    SpreadsheetApp.flush();
    return reply({ ok: true });
  } catch (error) {
    return reply({ ok: false, error: String(error) });
  } finally {
    lock.releaseLock();
  }
}

// Answers come from strangers. The ' keeps the sheet from running them as a formula.
function plain(value) {
  const text = String(value);
  return /^[=+\\-@\\t\\r']/.test(text) ? "'" + text : text;
}

function reply(answer) {
  return ContentService.createTextOutput(JSON.stringify(answer)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
`;
