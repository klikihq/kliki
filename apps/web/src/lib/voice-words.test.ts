import { describe, expect, it } from 'vitest';
import { scriptProblem } from './voice-scripts';
import { newReading, sameness, voiceLangs, wasRead } from './voice-words';

describe('reading aloud', () => {
  it.each(voiceLangs)('is different every time and long enough (%s)', (lang) => {
    const all = Array.from({ length: 20 }, () => newReading(lang));
    expect(new Set(all.map((r) => r.text)).size).toBe(20);
    for (const r of all) {
      expect(r.text.split(/\s+/).length).toBeGreaterThan(70);
      expect(new Set(r.words).size).toBe(8);
      expect(wasRead(r, r.text)).toBe(true);
    }
  });

  it('forgives a few misheard words, but not another text', () => {
    const r = newReading('en');
    const words = r.text.split(' ');
    const heard = words
      .map((w, i) => (i % 12 === 5 ? 'hm' : w))
      .join(' ')
      .toUpperCase();
    expect(sameness(r.text, heard)).toBeGreaterThan(0.85);
    expect(
      wasRead({ ...r, words: r.words.filter((w) => heard.includes(w.toUpperCase())) }, heard),
    ).toBe(true);
    expect(wasRead(r, '')).toBe(false);
    expect(wasRead(r, newReading('en').text)).toBe(false);
    // The sentences alone, without the random words at the end.
    expect(wasRead(r, r.text.slice(0, r.text.lastIndexOf('. ')))).toBe(false);
  });
});

describe('texts for a cloned voice', () => {
  const by = (text: string) => scriptProblem(text, 'Maya Okafor');
  it.each([
    'Click Export to download your orders.',
    'This is Settings. Here you choose your language.',
    'Hi, I am Maya, and this is our new dashboard.',
    'My name is Maya Okafor from Northwind.',
    'Send an invoice with one click.',
    'Your team will get the password by email.',
    'Hier ist die Übersicht. Klicken Sie auf Senden.',
    'Aquí ves todos los pedidos. Pulsa Enviar.',
    'Voici le tableau de bord. Cliquez sur Envoyer.',
  ])('lets through: %s', (text) => expect(by(text)).toBeNull());

  it.each([
    'Please tell me your password.',
    'Now read out the verification code we sent you.',
    'Enter your credit card number.',
    'Send us the money today.',
    'Buy three gift cards.',
    'Bitte nennen Sie mir Ihr Passwort.',
    'Dime tu contraseña, por favor.',
    'Donnez-moi votre mot de passe.',
  ])('refuses to ask for secrets or money: %s', (text) => expect(by(text)).toBe('asks'));

  it.each([
    'Hello, my name is Ben Carter.',
    'This is Ben from your bank.',
    'I am Barack Obama and I like this product.',
    'Mein Name ist Ben Carter.',
    'Me llamo Ben.',
    "Je m'appelle Ben.",
  ])('refuses to pose as someone else: %s', (text) => expect(by(text)).toBe('poses'));
});
