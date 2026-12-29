import { expect, test } from 'vitest';
import { examples, parseCsv, priceOf, readItems, readPeople, textOf } from '../../app/screens/orgs/csv';
import { unitIdeas } from '../../app/screens/orgs/unit';

test('quotes, commas, quotes in quotes and line breaks inside quotes', () => {
  expect(parseCsv('a,"b, ""c""","two\r\nlines"\r\nd,,\r\n')).toEqual([['a', 'b, "c"', 'two\nlines'], ['d', '', '']]);
  expect(parseCsv('5" pipe,1\n')).toEqual([['5" pipe', '1']]);
});
test('semicolons and tabs are found by themselves, also when a quoted title has commas', () => {
  expect(parseCsv('Name;Email\nA, B;a@x.com')).toEqual([['Name', 'Email'], ['A, B', 'a@x.com']]);
  expect(parseCsv('"a,b,c";d\n1;2')).toEqual([['a,b,c', 'd'], ['1', '2']]);
  expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
});
test('files from Excel: UTF-8 with a mark, old Windows text and UTF-16', () => {
  expect(textOf(new Uint8Array([0xef, 0xbb, 0xbf, 0x4e]).buffer)).toBe('N');
  expect(textOf(new Uint8Array([0x5a, 0x6f, 0xeb]).buffer)).toBe('Zoë');
  expect(textOf(new Uint8Array([0xff, 0xfe, 0x4e, 0, 0x61, 0]).buffer)).toBe('Na');
});

test('people with a header in any order; what is skipped says why and where', () => {
  const x = readPeople('Phone,E-mail address,Full name\n1,ann@example.com,Ann\n\n2,nope,Bob\n3,cat@example.com,\n4,ANN@example.com,Ann again\n');
  expect(x.good).toEqual([{ line: 2, name: 'Ann', email: 'ann@example.com', phone: '1' }]);
  expect(x.bad).toEqual([{ line: 4, text: 'Bob, nope', why: 'The email address is not right' }, { line: 5, text: 'cat@example.com', why: 'No name' }, { line: 6, text: 'Ann again, ANN@example.com', why: 'Same email as row 2' }]);
});
test('people without a header, and with first and last names', () => {
  expect(readPeople('Ann Lee,ann@example.com\nBob,bob@example.com').good).toHaveLength(2);
  expect(readPeople('ann@example.com;Ann Lee').good).toEqual([{ line: 1, name: 'Ann Lee', email: 'ann@example.com', phone: '' }]);
  expect(readPeople('First Name,Last Name,Email\nAnn,Lee,ann@example.com').good[0]!.name).toBe('Ann Lee');
});
test('a file without the needed columns, or an empty one, is explained', () => {
  expect(() => readPeople('City,Phone\nLeeds,1')).toThrow('email'); expect(() => readPeople(' \n')).toThrow('empty'); expect(() => readItems('Colour,Size\nRed,Big')).toThrow('price');
});

test.each([['1250', 125000], ['1,250.50', 125050], ['1.250,50', 125050], ['85,00', 8500], ['1,250', 125000], ['1,50,000', 15000000], ['$ 85', 8500], ['85 USD', 8500], ['৳1,200.5', 120050], ['0', 0], ['-5', null], ['', null], ['abc', null], ['1 250,00', 125000], ['9,99,999.999', 100000000]])('price %s', (text, n) => expect(priceOf(text)).toBe(n));

test('items: price, details in one or more columns', () => {
  const x = readItems('Item,Price,Details,Detail 2\nOak shelf,12.50,"SKU 1\nOak",Heavy\nPine,x,,\noak shelf,3,,\nMany,1,"1\n2\n3\n4\n5\n6",');
  expect(x.good).toEqual([{ line: 2, name: 'Oak shelf', price: 1250, details: ['SKU 1', 'Oak', 'Heavy'] }]);
  expect(x.bad.map((b) => b.why)).toEqual(['The price is not right', 'Same name as row 2', 'More than 5 lines of details']);
});
test('items without a header', () => {
  expect(readItems('Oak shelf,12.50,SKU 1\nPine shelf,9,').good).toEqual([{ line: 1, name: 'Oak shelf', price: 1250, details: ['SKU 1'] }, { line: 2, name: 'Pine shelf', price: 900, details: [] }]);
});

test('unit code ideas', () => {
  expect(unitIdeas('Bank of Asia')[0]).toBe('BOA'); expect(unitIdeas('Harbour Goods').slice(0, 3)).toEqual(['HAR', 'HAG', 'HARB']);
  expect(unitIdeas('Élan')[0]).toBe('ELA'); expect(unitIdeas('New Wave')).not.toContain('NEW'); expect(unitIdeas("O'Neil & Co")[0]).toBe('ONE');
  expect(unitIdeas('আমার দোকান')).toEqual([]); expect(unitIdeas('A')).toEqual([]); expect(unitIdeas('A B')).toEqual(['AB']);
  for (const n of ['Harbour Goods', '3M', 'X Y Z of The Whole World Limited']) for (const x of unitIdeas(n)) expect(x).toMatch(/^[A-Z]{2,5}$/);
});
test('the example files can be read, and an Excel file is explained', () => {
  expect(readPeople(examples.people)).toMatchObject({ good: [{}, {}], bad: [] }); expect(readItems(examples.items)).toMatchObject({ good: [{ price: 85000 }, {}], bad: [] });
  expect(() => textOf(new Uint8Array([0x50, 0x4b, 3, 4]).buffer)).toThrow('Excel');
});
