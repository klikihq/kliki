import { expect, it } from 'vitest';
import { fileNames, logoFor, readPeople } from './people';

it('reads people from a table or a list', () => {
  expect(readPeople('Name, Company\nEva, Acme\n"Li, Jun",Globex\n\nEva, Acme\n')).toEqual([
    { name: 'Eva', company: 'Acme' },
    { name: 'Li, Jun', company: 'Globex' },
  ]);
  expect(readPeople('Eva\tAcme, Inc.\r\nSam;')).toEqual([
    { name: 'Eva', company: 'Acme, Inc.' },
    { name: 'Sam', company: '' },
  ]);
  expect(readPeople('"She said ""hi""", X')[0]!.name).toBe('She said "hi"');
});

it('finds the logo of a company by the name of the file', () => {
  const files = ['acme.png', 'acme-labs.png', 'globex.svg', 'x.png'].map((name) => ({ name }));
  const of = (company: string) => logoFor({ name: '', company }, files)?.name ?? null;
  expect(of('Acme')).toBe('acme.png');
  expect(of('Acme Labs GmbH')).toBe('acme-labs.png');
  expect(of('Globex')).toBe('globex.svg');
  // One letter in common says nothing.
  expect(of('Xylo')).toBeNull();
  expect(of('')).toBeNull();
});

it('gives every file its own name', () => {
  const eva = { name: 'Eva', company: 'A/B' };
  expect(fileNames('Tour', [eva, eva, { name: 'Sam', company: '' }])).toEqual([
    'Tour - A B - Eva',
    'Tour - A B - Eva (2)',
    'Tour - Sam',
  ]);
});
