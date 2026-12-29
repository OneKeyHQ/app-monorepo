import {
  formatSignedMessage,
  inferBitcoinFormat,
  parseInsertedMessage,
  parseSignedMessage,
} from './signedMessage';

const fields = {
  message: '  first\n\n-----BEGIN SIGNATURE-----\nlast  ',
  address: 'address',
  signature: 'signature',
};
const block = formatSignedMessage({ ...fields, network: 'BITCOIN' });

describe('Copy all → Verify message', () => {
  test.each([
    'first\r\nsecond',
    'first\rsecond',
    '\r\nfirst\nsecond\r',
    'last\r\n',
  ])(
    'preserves original carriage returns inside an LF envelope (%#)',
    (message) => {
      const original = { ...fields, message };
      const text = formatSignedMessage({ ...original, network: 'ETHEREUM' });
      expect(parseSignedMessage(text)).toEqual(original);
      expect(parseInsertedMessage('', text)).toEqual(original);
    },
  );
  test.each(['BITCOIN', 'ETHEREUM', 'SOLANA'])(
    'preserves %s message bytes and trims only the other fields',
    (network) => {
      const text = formatSignedMessage({
        ...fields,
        address: '  address  ',
        signature: ' signature ',
        network,
      });
      expect(parseSignedMessage(text)).toEqual(fields);
      expect(
        parseSignedMessage(` \n${text.replaceAll('\n', '\r\n')}\n`),
      ).toEqual(fields);
    },
  );
  test.each([
    'Hello OneKey',
    `prefix ${block}`,
    `${block} trailing`,
    block.slice(0, -1),
    block.replace('END BITCOIN', 'END SOLANA'),
    block.replace('address', ' '),
    block.replace('signature', ''),
    block.replace('address\n', ''),
    block.replaceAll('BITCOIN', 'OTHER'),
    `${block}\n${block}`,
  ])('leaves ordinary and incomplete pastes alone (%#)', (text) => {
    expect(parseSignedMessage(text)).toBeUndefined();
    expect(parseInsertedMessage('', text)).toBeUndefined();
  });
  test.each(['address', 'signature'])(
    'rejects mixed line endings in the raw %s field',
    (field) => {
      const windows = block.replaceAll('\n', '\r\n');
      for (const value of [
        `${field}\nextra`,
        `${field}\rextra`,
        `\n${field}`,
        `${field}\r`,
      ]) {
        const text = windows.replace(field, value);
        expect(parseSignedMessage(text)).toBeUndefined();
        expect(parseInsertedMessage('', text)).toBeUndefined();
      }
      expect(
        parseSignedMessage(block.replace(field, `${field}\rextra`)),
      ).toBeUndefined();
    },
  );
  test.each([
    ['', block],
    ['old', block],
    ['old', `o${block}ld`],
    ['old', `o${block}d`],
    ['old', `${block}old`],
    ['old', `old${block}`],
    ['-note', `${block}-note`],
    ['text---note', `text${block}---note`],
    ['a--b', `a-${block}-b`],
    ['-----BEGIN ', `${block}-----BEGIN `],
    ['-----BEGIN ', `-----BEGIN ${block}`],
    [
      '-----BEGIN BITCOIN SIGNED MESSAGE-----\n',
      `-----BEGIN BITCOIN SIGNED MESSAGE-----\n${block}`,
    ],
    ['x'.repeat(500), block],
  ])(
    'extracts a native insertion or selection replacement (%#)',
    (old, text) => {
      expect(parseInsertedMessage(old, text)).toEqual(fields);
    },
  );
  test.each(['', 'x', 'other'])(
    'ignores an edit inside an existing block (%#)',
    (replacement) => {
      const previous = `Note: ${block}`;
      expect(
        parseInsertedMessage(previous, previous.replace('first', replacement)),
      ).toBeUndefined();
    },
  );
  test('ignores deleting a prefix even if the remaining text is a complete block', () => {
    expect(parseInsertedMessage(`Note: ${block}`, block)).toBeUndefined();
  });
  test('does not borrow a dash from the old text to complete a partial paste', () => {
    expect(parseInsertedMessage('-note', `${block}note`)).toBeUndefined();
  });
  test.each([26, 27, 42, 43])(
    'checks the compact signature header %i',
    (header) => {
      const signature = Buffer.alloc(65, header).toString('base64');
      expect(inferBitcoinFormat(signature, false)).toBe(
        header >= 27 && header <= 42 ? 'bip137' : 'bip322',
      );
      expect(inferBitcoinFormat(signature, true)).toBe('bip322');
    },
  );
  test('distinguishes a witness signature and preserves empty defaults', () => {
    expect(
      inferBitcoinFormat(Buffer.alloc(107, 32).toString('base64'), false),
    ).toBe('bip322');
    expect(inferBitcoinFormat('', false)).toBe('bip137');
    expect(inferBitcoinFormat('', true)).toBe('bip322');
  });
});
