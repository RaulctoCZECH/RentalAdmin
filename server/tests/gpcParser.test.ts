import assert from 'node:assert/strict';
import test from 'node:test';
import { extractMessageFrom076, parseGpc } from '../src/utils/gpcParser.js';

function put(target: string[], start: number, value: string): void {
  Array.from(value).forEach((character, offset) => {
    target[start + offset] = character;
  });
}

function create075(options: {
  movementType?: '1' | '2';
  shortMessage?: string;
  amountInHellers?: string;
  vs?: string;
} = {}): string {
  const line = Array<string>(123).fill(' ');
  put(line, 0, '075');
  put(line, 3, '1234567890123456');
  put(line, 19, '9876543210000000');
  put(line, 48, options.amountInHellers ?? '000000150000');
  put(line, 60, options.movementType ?? '2');
  put(line, 61, (options.vs ?? '12345').padStart(10, '0'));
  put(line, 91, '100926');
  put(line, 97, (options.shortMessage ?? '').slice(0, 20));
  // Následující blok začíná přesně na indexu 117 a nesmí se dostat do textu.
  put(line, 117, '000000');
  return line.join('');
}

function create076(fields: string[]): string {
  const line = Array<string>(160).fill(' ');
  put(line, 0, '076');
  // Identifikační oblast končí číslicí 9 na indexu 19. Parser ji nesmí
  // připojit před první znak zprávy.
  put(line, 3, '00000000000000009');
  fields.slice(0, 4).forEach((field, index) => {
    put(line, 20 + index * 35, field.slice(0, 35));
  });
  return line.join('');
}

test('uses and normalizes the 20-character message fallback from 075', () => {
  const [transaction] = parseGpc(create075({ shortMessage: '  Platba   najmu  ' }));

  assert.equal(transaction.message, 'Platba najmu');
  assert.equal(transaction.counterAccountName, null);
});

test('076 message overrides the shortened message from 075', () => {
  const input = [
    create075({ shortMessage: 'Zkraceny fallback' }),
    create076(['Plná zpráva pro příjemce', 'druhá textová část']),
  ].join('\r\n');

  const [transaction] = parseGpc(input);
  assert.equal(transaction.message, 'Plná zpráva pro příjemce druhá textová část');
  assert.equal(transaction.counterAccountName, 'Zkraceny fallback');
  assert.equal(transaction.rawLine.split('\n').length, 2);
});

test('075 account name is exactly 20 characters and excludes the zero block at index 117', () => {
  const input = [
    create075({ shortMessage: 'Auto Bohemia s.r.o.' }),
    create076(['Zpráva pro příjemce']),
  ].join('\n');

  const [transaction] = parseGpc(input);
  assert.equal(transaction.counterAccountName, 'Auto Bohemia s.r.o.');
  assert.equal(transaction.counterAccountName?.endsWith('0'), false);
});

test('reads all four 35-character fields and preserves a word across a full field boundary', () => {
  const firstField = 'A'.repeat(35);
  const message = extractMessageFrom076(create076([firstField, 'BC', 'třetí', 'čtvrté pole']));

  assert.equal(message, `${firstField}BC třetí čtvrté pole`);
  assert.equal(message?.startsWith('9'), false);
});

test('joins message text from multiple consecutive 076 records', () => {
  const input = [
    create075({ shortMessage: 'Fallback' }),
    create076(['První řádek']),
    create076(['druhý řádek']),
  ].join('\n');

  const [transaction] = parseGpc(input);
  assert.equal(transaction.message, 'První řádek druhý řádek');
});

test('an empty 076 text area takes precedence and normalizes to null', () => {
  const [transaction] = parseGpc([
    create075({ shortMessage: 'Fallback' }),
    create076([]),
  ].join('\n'));

  assert.equal(transaction.message, null);
  assert.equal(transaction.counterAccountName, 'Fallback');
});

test('does not attach an outgoing transaction continuation to the next incoming transaction', () => {
  const transactions = parseGpc([
    create075({ movementType: '1', shortMessage: 'Výdaj' }),
    create076(['Text výdaje']),
    create075({ movementType: '2', shortMessage: 'Příjem' }),
  ].join('\n'));

  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].message, 'Příjem');
});

test('bank statement amounts round half up to whole crowns before they reach the UI', () => {
  for (const [raw,expected] of [['000000002320',23],['000000002349',23],['000000002350',24],['000000002399',24]] as const) {
    assert.equal(parseGpc(create075({amountInHellers:raw}))[0].amount,expected);
  }
  assert.deepEqual(parseGpc(create075({amountInHellers:'000000000049'})),[]);
});

test('invalid statements explain the format in Czech without bank instructions or internal fields', () => {
  const valid = create075();
  const cases = [
    ['', 'Nahraný soubor je prázdný.'],
    ['\uFEFF\u001a', 'Nahraný soubor je prázdný.'],
    ['datum;částka', 'Nahraný soubor nemá platný formát GPC výpisu.'],
    ['\uFEFF074 záhlaví\r\n\u001a', 'GPC výpis neobsahuje žádné pohyby.'],
    ['075 krátký řádek', 'neúplný řádek 1'],
    [valid.slice(0, 60) + '8' + valid.slice(61), 'neplatný typ pohybu'],
    [create075({ amountInHellers: 'xxxxxx000000' }), 'neplatná částka'],
    [create075({ amountInHellers: '000000000000' }), 'neplatná příchozí částka'],
    [valid.slice(0, 91) + 'xx0926' + valid.slice(97), 'neplatné datum'],
    [valid.slice(0, 91) + '310926' + valid.slice(97), 'neplatné datum'],
  ];
  for (const [source, expected] of cases) {
    assert.throws(() => parseGpc(source), (error: Error) => {
      assert.ok(error.message.includes(expected));
      assert.match(error.message, /[áčďéěíňóřšťúůýž]/i);
      assert.doesNotMatch(error.message, /075|DDMMYY|export|stáhnout/i);
      return true;
    });
  }
});
