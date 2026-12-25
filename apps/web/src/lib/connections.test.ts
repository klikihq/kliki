import { runInNewContext } from 'node:vm';
import { ConnectionInput } from '@kliki/schema';
import { describe, expect, it } from 'vitest';
import { outcome, requestFor, scriptAnswerAt, wants, type Message } from './connections';
import { sheetScript } from './sheet-script';

const form = (over: Partial<Message['data']> = {}): Message => ({
  type: 'form.submitted',
  timestamp: '2027-01-02T10:00:00.000Z',
  data: {
    demo: { title: 'Tour <1> & more', url: 'https://demos.example.com/d/abc' },
    response: {
      name: 'Maya de Wit',
      email: 'maya@example.com',
      answers: [
        { label: 'Company name', type: 'text', value: 'Acme' },
        { label: 'Phone', type: 'phone', value: '+31 6 1234' },
        { label: 'Note', type: 'text', value: '<!channel> =1+1' },
        { label: 'May we call?', type: 'consent', value: true },
      ],
    },
    visit: { link: { name: 'Newsletter' } },
    ...over,
  },
});
const test: Message = { type: 'test', timestamp: '2027-01-02T10:00:00.000Z', data: {} };
const contact: Message = {
  type: 'assistant.contact',
  timestamp: '2027-01-02T10:00:00.000Z',
  data: { name: null, email: 'bo@example.com', questions: ['How much\nis it?'] },
};
const whatsapp = { phoneId: '12345', to: '+15550100', template: 'new_lead', language: 'en_US' };
const make = (kind: Parameters<typeof requestFor>[0], message: Message, secret = 'key') => {
  const request = requestFor(
    kind,
    { url: 'https://script.google.com/macros/s/x/exec', secret, config: whatsapp },
    'id-1',
    message,
  );
  return { ...request, json: request.body ? JSON.parse(request.body) : null };
};

describe('what each tool is sent', () => {
  it('Slack: nothing a visitor types can call out a channel or fake a link', () => {
    const { url, json } = make('slack', form(), 'https://hooks.slack.com/services/T/B/x');
    expect(url).toBe('https://hooks.slack.com/services/T/B/x');
    expect(json.text).toContain('Maya de Wit (maya@example.com) sent a form');
    expect(json.text).toContain('Tour &lt;1&gt; &amp; more');
    expect(json.text).toContain('• Note: &lt;!channel&gt; =1+1');
    expect(json.text).toContain('• May we call?: Yes');
    expect(json.text).not.toMatch(/[<>]/);
    expect(make('slack', contact).json.text).toContain('• How much is it?');
    expect(make('slack', test).json.text).toContain('This is a test');
  });

  it('HubSpot: a contact with what was given, and no made-up one for a test', () => {
    expect(make('hubspot', form())).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer key' },
      json: {
        properties: {
          email: 'maya@example.com',
          firstname: 'Maya',
          lastname: 'de Wit',
          phone: '+31 6 1234',
          company: 'Acme',
        },
      },
    });
    expect(make('hubspot', contact).json.properties).toEqual({ email: 'bo@example.com' });
    expect(make('hubspot', test)).toMatchObject({ method: 'GET', body: '' });
    const nobody = form({ response: { name: 'Maya', email: null, answers: [] } });
    expect(wants('hubspot', nobody.data)).toBe(false);
    expect(wants('hubspot', contact.data)).toBe(true);
    expect(wants('slack', nobody.data)).toBe(true);
  });

  it('WhatsApp: the template with who and where, on one line each', () => {
    const { url, json } = make('whatsapp', form({ name: null }));
    expect(url).toBe('https://graph.facebook.com/v27.0/12345/messages');
    expect(json).toMatchObject({ to: '+15550100', template: { name: 'new_lead' } });
    const texts = (m: Message) =>
      make('whatsapp', m).json.template.components[0].parameters.map(
        (p: { text: string }) => p.text,
      );
    expect(texts(form())).toEqual(['Maya de Wit, maya@example.com', 'Tour <1> & more']);
    for (const m of [form(), contact, test, { ...test, type: 'demo.viewed' }])
      for (const text of texts(m)) expect(text).toMatch(/^\S.*$/);
  });

  it('says what went wrong', () => {
    expect(outcome('slack', 200, 'ok').error).toBeNull();
    expect(outcome('slack', 404, 'channel_not_found')).toEqual({
      error: 'status',
      detail: 'channel_not_found',
    });
    expect(outcome('hubspot', 400, '{"status":"error","message":"bad email"}')).toEqual({
      error: 'status',
      detail: 'bad email',
    });
    // Someone it already knows. That contact must not change.
    expect(outcome('hubspot', 409, '{"message":"Contact already exists."}').error).toBeNull();
    const long = `{"error":{"message":"(#132001) Template \\"x\\" is missing","data":"${'x'.repeat(600)}`;
    expect(outcome('whatsapp', 400, long.slice(0, 500)).detail).toContain('(#132001)');
    // A page of Google's that asks to sign in is a good answer, but not from the script.
    expect(outcome('sheets', 200, '<html>Sign in')).toEqual({ error: 'refused', detail: null });
    expect(outcome('sheets', 200, '{"ok":false,"error":"wrong key"}').detail).toBe('wrong key');
  });

  it("only follows a redirect to where Google keeps scripts' answers", () => {
    const good = 'https://script.googleusercontent.com/macros/echo?x=1';
    expect(scriptAnswerAt(302, good)).toBe(good);
    for (const bad of [
      'https://accounts.google.com/',
      'http://script.googleusercontent.com/',
      'https://script.googleusercontent.com.evil.example/',
      '/relative',
      null,
    ])
      expect(scriptAnswerAt(302, bad)).toBeNull();
    expect(scriptAnswerAt(200, good)).toBeNull();
  });
});

describe('the script for Google Sheets', () => {
  /** Just enough of a sheet. Google's own behaviour can't be tested here. */
  function book() {
    const cells: string[][] = [];
    const sheet = {
      getLastColumn: () => Math.max(0, ...cells.map((r) => r.length)),
      getLastRow: () => cells.length,
      getRange: (row: number, col: number, rows: number, cols: number) => ({
        getValues: () =>
          Array.from({ length: rows }, (_, y) =>
            Array.from({ length: cols }, (_, x) => cells[row - 1 + y]?.[col - 1 + x] ?? ''),
          ),
        setValues: (values: string[][]) => {
          values.forEach((line, y) => {
            const at = (cells[row - 1 + y] ??= []);
            line.forEach((v, x) => (at[col - 1 + x] = v.replace(/^'/, '')));
          });
        },
      }),
    };
    const context = {
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
      SpreadsheetApp: {
        getActive: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet }),
        flush: () => {},
      },
      ContentService: {
        MimeType: { JSON: 'json' },
        createTextOutput: (text: string) => ({ setMimeType: () => text }),
      },
    };
    const key = 'k'.repeat(32);
    const post = (body: string) =>
      JSON.parse(
        runInNewContext(`${sheetScript(key)}\ndoPost(e)`, {
          ...context,
          e: { postData: { contents: body } },
        }) as string,
      ) as { ok: boolean; error?: string };
    return { cells, key, post, context };
  }
  const send = (message: Message, id: string, key: string) =>
    requestFor('sheets', { url: 'https://x/exec', secret: key, config: {} }, id, message).body;

  it('adds rows and columns, once per message', () => {
    const { cells, key, post } = book();
    expect(post(send(test, 'a', key))).toEqual({ ok: true });
    expect(post(send(form(), 'b', key))).toEqual({ ok: true });
    expect(post(send(form(), 'b', key))).toEqual({ ok: true });
    expect(cells).toHaveLength(3);
    const [heads, , row] = cells;
    const at = (name: string) => row![heads!.indexOf(name)];
    expect(heads!.slice(0, 4)).toEqual(['ID', 'Time', 'Event', 'Demo']);
    expect(at('Email')).toBe('maya@example.com');
    expect(at('Company name')).toBe('Acme');
    expect(at('May we call?')).toBe('Yes');
  });

  it('refuses strangers and keeps formulas from running', () => {
    const { cells, post, context } = book();
    expect(post(send(form(), 'b', 'other'))).toEqual({ ok: false, error: 'wrong key' });
    expect(post('nonsense')).toMatchObject({ ok: false });
    expect(cells).toHaveLength(0);
    const plain = runInNewContext(`${sheetScript('k')}\nplain`, context) as (v: string) => string;
    for (const bad of ['=HYPERLINK("x")', '+1', '-1', '@x']) expect(plain(bad)).toBe(`'${bad}`);
    expect(plain('Maya')).toBe('Maya');
  });

  it('gives a question its own column when its name is taken', () => {
    const { row } = JSON.parse(
      send(
        form({
          response: {
            name: 'Maya',
            email: null,
            answers: [{ label: 'Name', type: 'text', value: 'Other' }],
          },
        }),
        'a',
        'k',
      ),
    ) as { row: Record<string, string> };
    expect(row).toMatchObject({ Name: 'Maya', 'Name *': 'Other' });
  });
});

describe('what can be typed in', () => {
  const ok = (value: object) => ConnectionInput.safeParse({ events: ['form.submitted'], ...value });
  it('only takes addresses of the tool itself', () => {
    expect(ok({ kind: 'slack', url: 'https://hooks.slack.com/services/T/B/x' }).success).toBe(true);
    for (const url of [
      'https://hooks.slack.com/triggers/x',
      'https://hooks.slack.com.evil.example/services/x',
      'http://hooks.slack.com/services/x',
      'https://a:b@hooks.slack.com/services/x',
      'https://hooks.slack.com:8443/services/x',
    ])
      expect(ok({ kind: 'slack', url }).success, url).toBe(false);
    const key = 'k'.repeat(32);
    const at = (url: string) => ok({ kind: 'sheets', key, url }).success;
    expect(at('https://script.google.com/macros/s/AK/exec')).toBe(true);
    expect(at('https://script.google.com/a/macros/acme.com/s/AK/exec')).toBe(true);
    expect(at('https://script.google.com/macros/s/AK/dev')).toBe(false);
  });
  it('checks numbers, keys and events', () => {
    const base = { ...whatsapp, kind: 'whatsapp', token: 'abc' };
    expect(ok({ ...base, to: '+1 (650) 555-1234' }).data).toMatchObject({ to: '+16505551234' });
    expect(ok({ ...base, to: '650 555 1234' }).success).toBe(false);
    expect(ok({ ...base, phoneId: '1/../x' }).success).toBe(false);
    expect(ok({ ...base, token: 'a\nb' }).success).toBe(false);
    expect(ok({ kind: 'hubspot', token: 'x', events: ['demo.viewed'] }).success).toBe(false);
  });
});
