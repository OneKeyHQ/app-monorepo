import {
  ESendTxMessageFormat,
  getSendTxMessageCommittedText,
  getSendTxMessageOtherFormat,
  parseSendTxMessage,
} from './sendTxMessageUtils';

describe('parseSendTxMessage', () => {
  it('reports an empty message without any data', () => {
    expect(parseSendTxMessage({ message: '' })).toEqual({
      format: ESendTxMessageFormat.Empty,
      hexData: '',
    });
  });

  it.each([
    ['digits only', '666', '0x363636'],
    ['hex-looking letters', 'deadbeef', '0x6465616462656566'],
    ['plain text', 'hello', '0x68656c6c6f'],
    ['non-ASCII text', '你好', '0xe4bda0e5a5bd'],
    ['a prefix followed by text', '0xhello', '0x307868656c6c6f'],
  ])('encodes %s as UTF-8', (_label, message, hexData) => {
    expect(parseSendTxMessage({ message })).toEqual({
      format: ESendTxMessageFormat.Utf8,
      hexData,
    });
  });

  it.each([
    ['whole bytes', '0x363636', '0x363636'],
    ['mixed-case digits', '0xDeadBeef', '0xDeadBeef'],
    ['an uppercase prefix', '0X66', '0x66'],
    ['the bare prefix', '0x', '0x'],
  ])('passes %s through as raw data', (_label, message, hexData) => {
    expect(parseSendTxMessage({ message })).toEqual({
      format: ESendTxMessageFormat.Hex,
      hexData,
    });
  });

  it.each(['0x666', '0X6', '0xabc'])(
    'rejects %s, which has an odd number of hex digits',
    (message) => {
      expect(parseSendTxMessage({ message })).toEqual({
        format: ESendTxMessageFormat.InvalidHex,
        hexData: '',
      });
    },
  );

  describe('when only raw data is allowed', () => {
    it.each(['666', 'deadbeef', 'hello', '0xhello', '0x666'])(
      'rejects %s',
      (message) => {
        expect(parseSendTxMessage({ message, isHexOnly: true })).toEqual({
          format: ESendTxMessageFormat.InvalidHex,
          hexData: '',
        });
      },
    );

    it('still passes prefixed whole bytes through', () => {
      expect(
        parseSendTxMessage({ message: '0xa9059cbb', isHexOnly: true }),
      ).toEqual({
        format: ESendTxMessageFormat.Hex,
        hexData: '0xa9059cbb',
      });
    });

    it('still reports an empty message as empty', () => {
      expect(parseSendTxMessage({ message: '', isHexOnly: true })).toEqual({
        format: ESendTxMessageFormat.Empty,
        hexData: '',
      });
    });
  });

  // The iOS pinyin keyboard reports text that is still being composed with
  // U+2006 between its segments, and commits it without them.
  describe('while the iOS pinyin keyboard is composing', () => {
    it.each(['0x\u2006666', '0x\u2006a\u2006b\u2006c'])(
      'rejects %j, which commits to an odd number of hex digits',
      (message) => {
        expect(parseSendTxMessage({ message, isComposing: true })).toEqual({
          format: ESendTxMessageFormat.InvalidHex,
          hexData: '',
        });
      },
    );

    it.each([
      ['0x\u20066666', '0x6666'],
      ['0x\u2006a\u2006b\u2006c\u2006d', '0xabcd'],
    ])(
      'passes %j through as the raw data it commits to',
      (message, hexData) => {
        expect(parseSendTxMessage({ message, isComposing: true })).toEqual({
          format: ESendTxMessageFormat.Hex,
          hexData,
        });
        expect(
          parseSendTxMessage({ message, isHexOnly: true, isComposing: true }),
        ).toEqual({
          format: ESendTxMessageFormat.Hex,
          hexData,
        });
      },
    );

    it('encodes text as the UTF-8 message it commits to', () => {
      expect(
        parseSendTxMessage({ message: 'ni\u2006hao', isComposing: true }),
      ).toEqual(parseSendTxMessage({ message: 'nihao' }));
    });

    it('reports a message of separators alone as empty', () => {
      expect(
        parseSendTxMessage({ message: '\u2006', isComposing: true }),
      ).toEqual({
        format: ESendTxMessageFormat.Empty,
        hexData: '',
      });
    });
  });

  // Pasted or committed text: a U+2006 in it is a character of the message.
  describe('with a U+2006 that the user entered', () => {
    it('keeps it in the UTF-8 message', () => {
      expect(parseSendTxMessage({ message: 'ni\u2006hao' })).toEqual({
        format: ESendTxMessageFormat.Utf8,
        hexData: '0x6e69e2808668616f',
      });
      expect(parseSendTxMessage({ message: '\u2006' })).toEqual({
        format: ESendTxMessageFormat.Utf8,
        hexData: '0xe28086',
      });
    });

    it('does not read 0x-prefixed text around it as raw data', () => {
      expect(parseSendTxMessage({ message: '0x70a0\u20068231' })).toEqual({
        format: ESendTxMessageFormat.Utf8,
        hexData: '0x307837306130e2808638323331',
      });
    });

    it('rejects it where the recipient takes raw data only', () => {
      expect(
        parseSendTxMessage({ message: '0x70a0\u20068231', isHexOnly: true }),
      ).toEqual({
        format: ESendTxMessageFormat.InvalidHex,
        hexData: '',
      });
    });
  });
});

describe('getSendTxMessageCommittedText', () => {
  it.each([
    ['0x\u2006a\u2006b\u2006c\u2006d', '0xabcd'],
    ['ni\u2006hao', 'nihao'],
    ['0x6666', '0x6666'],
    ['ni hao', 'ni hao'],
  ])('commits %j as %j', (composingText, committedText) => {
    expect(getSendTxMessageCommittedText(composingText)).toBe(committedText);
  });
});

describe('getSendTxMessageOtherFormat', () => {
  it('shows raw data as the UTF-8 text it decodes to', () => {
    expect(
      getSendTxMessageOtherFormat(parseSendTxMessage({ message: '0x363636' })),
    ).toBe('666');
  });

  it('shows text as the data it is encoded to', () => {
    expect(
      getSendTxMessageOtherFormat(parseSendTxMessage({ message: '666' })),
    ).toBe('0x363636');
  });

  it('keeps a U+2006 that the user entered in the data it shows', () => {
    expect(
      getSendTxMessageOtherFormat(
        parseSendTxMessage({ message: 'ni\u2006hao' }),
      ),
    ).toBe('0x6e69e2808668616f');
  });

  it('decodes raw data that the pinyin keyboard is still composing', () => {
    expect(
      getSendTxMessageOtherFormat(
        parseSendTxMessage({ message: '0x\u2006363636', isComposing: true }),
      ),
    ).toBe('666');
  });

  it.each(['', '0x666'])('shows nothing for %j', (message) => {
    expect(getSendTxMessageOtherFormat(parseSendTxMessage({ message }))).toBe(
      '',
    );
  });
});
