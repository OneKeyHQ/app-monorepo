import { createLogRedactor } from './createLogRedactor';

const PRIVATE_KEY = 'a1'.repeat(32);
const WIF = 'L1aW4aubDFB7yfras2S1mN3bqg9nwySY8nkoLmJebSLD5BWv3ENZ';
const XPRV =
  'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi';
const MNEMONIC_WORDS = [...Array<string>(11).fill('abandon'), 'about'];
const TX_HASH = `0x${'b2'.repeat(32)}`;

const encoder = new TextEncoder();

function redact(text: string, pageBytes = 64 * 1024) {
  const redactor = createLogRedactor();
  const bytes = encoder.encode(text);
  const pages: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += pageBytes) {
    pages.push(redactor.push(bytes.slice(offset, offset + pageBytes)));
  }
  pages.push(redactor.finish());
  return Buffer.concat(pages).toString('utf8');
}

describe('createLogRedactor', () => {
  it.each([
    ['recovery phrase', `restore ${MNEMONIC_WORDS.join(' ')}`],
    ['recovery phrase, one word per line', MNEMONIC_WORDS.join('\n')],
    ['private key', `key 0x${PRIVATE_KEY}`],
    ['private key without a prefix', `{"key":"${PRIVATE_KEY}"}`],
    ['WIF', `wif ${WIF} done`],
    ['xprv', `{"xprv":"${XPRV}"}`],
    ['Bearer token', `Authorization: Bearer ${'Ab3_-.'.repeat(8)}`],
    ['JWT payload', `{"token":"eyJ${'Ab3d'.repeat(16)}"}`],
  ])('removes a %s', (_name, message) => {
    const secrets = [
      MNEMONIC_WORDS.join(' '),
      MNEMONIC_WORDS.join('\n'),
      PRIVATE_KEY,
      WIF,
      XPRV,
      'Ab3',
    ];
    const output = redact(`before\r\n${message}\r\nafter\r\n`);
    expect(output).toContain('[REDACTED]');
    secrets.forEach((secret) => expect(output).not.toContain(secret));
    expect(output.startsWith('before\r\n')).toBe(true);
    expect(output.endsWith('\r\nafter\r\n')).toBe(true);
  });

  it.each([
    `{"txId":"${TX_HASH}"}`,
    `{"network":"btc--0","txids":["${'c3'.repeat(32)}","${'d4'.repeat(32)}"]}`,
    `send to 0x${'e5'.repeat(20)} failed with code 500`,
    'from bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq on btc--0',
    'instanceId 0f8fad5b-d9cb-469f-a165-70867728950e 日志🙂',
  ])('keeps %s', (message) => {
    expect(redact(`${message}\r\n`)).toBe(`${message}\r\n`);
  });

  it('keeps a transaction hash and redacts a raw key in the same entry', () => {
    expect(redact(`{"txids":["${TX_HASH}"],"key":"${PRIVATE_KEY}"}\r\n`)).toBe(
      `{"txids":["${TX_HASH}"],"key":"[REDACTED]"}\r\n`,
    );
  });

  it('gives the same result wherever a page boundary falls', () => {
    const text = `日志🙂 key ${PRIVATE_KEY}\r\n${MNEMONIC_WORDS.join('\n')}\r\nlast ${WIF}`;
    const expected = redact(text);
    expect(expected).toBe(
      '日志🙂 key [REDACTED]\r\n[REDACTED]\r\nlast [REDACTED]',
    );
    for (let pageBytes = 1; pageBytes <= 128; pageBytes += 1) {
      expect(redact(text, pageBytes)).toBe(expected);
    }
  });

  it('does not join words from separate messages into one phrase', () => {
    const text = 'abandon\r\n'.repeat(24);
    expect(redact(text)).toBe(text);
  });
});
