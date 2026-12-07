import { ESendTxMessageFormat, parseSendTxMessage } from './sendTxMessageUtils';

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
});
