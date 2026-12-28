import { ERRORS, HardwareErrorCode } from '@onekeyfe/hd-shared';

import { PROTOCOLS_SUPPORTED_TO_OPEN } from '@onekeyhq/shared/src/consts/urlProtocolConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  buildBasicOptions,
  sanitizeSensitiveHttpBreadcrumb,
  sanitizeSensitiveNavigationBreadcrumb,
  testUtils,
} from './basicOptions';

const {
  checkPrivateKey,
  checkAndRedactMnemonicWords,
  sanitizeText,
  sanitizeStacktrace,
  isFilterErrorAndSkipSentry,
} = testUtils;

// Test private keys (real format, fake values)
const TEST_ETH_PRIVATE_KEY =
  '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef';
const TEST_RAW_HEX_KEY =
  'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
const TEST_BTC_WIF_KEY_5 =
  '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';
const TEST_BTC_WIF_KEY_K =
  'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn';
const TEST_BTC_WIF_KEY_L =
  'L1aW4aubDFB7yfras2S1mN3bqg9nwySY8nkoLmJebSLD5BWv3ENZ';
const TEST_EXTENDED_KEY =
  'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';

// Test mnemonic words (from BIP39 English wordlist)
const TEST_MNEMONIC_12 =
  'abandon ability able about above absent absorb abstract absurd abuse access accident';
const TEST_MNEMONIC_3 = 'abandon ability able';

describe('checkPrivateKey', () => {
  test('should detect Ethereum private key with 0x prefix', () => {
    expect(checkPrivateKey(TEST_ETH_PRIVATE_KEY)).toBe(true);
  });

  test('should detect raw 64-char hex private key', () => {
    expect(checkPrivateKey(TEST_RAW_HEX_KEY)).toBe(true);
  });

  test('should detect Bitcoin WIF format (starting with 5)', () => {
    expect(checkPrivateKey(TEST_BTC_WIF_KEY_5)).toBe(true);
  });

  test('should detect Bitcoin WIF format (starting with K)', () => {
    expect(checkPrivateKey(TEST_BTC_WIF_KEY_K)).toBe(true);
  });

  test('should detect Bitcoin WIF format (starting with L)', () => {
    expect(checkPrivateKey(TEST_BTC_WIF_KEY_L)).toBe(true);
  });

  test('should detect 128-char extended key', () => {
    expect(checkPrivateKey(TEST_EXTENDED_KEY)).toBe(true);
  });

  test('should NOT detect short strings', () => {
    expect(checkPrivateKey('short')).toBe(false);
    expect(checkPrivateKey('1234567890')).toBe(false);
  });

  test('should NOT detect normal long strings', () => {
    expect(checkPrivateKey('this is a normal error message that is long')).toBe(
      false,
    );
  });

  test('should handle non-string input', () => {
    expect(checkPrivateKey(null as any)).toBe(false);
    expect(checkPrivateKey(undefined as any)).toBe(false);
    expect(checkPrivateKey(123 as any)).toBe(false);
  });
});

describe('checkAndRedactMnemonicWords', () => {
  test('should redact 3+ consecutive mnemonic words', () => {
    const words = TEST_MNEMONIC_3.split(' ');
    const result = checkAndRedactMnemonicWords(words);
    expect(result).toEqual(['****', '****', '****']);
  });

  test('should redact 12 consecutive mnemonic words', () => {
    const words = TEST_MNEMONIC_12.split(' ');
    const result = checkAndRedactMnemonicWords(words);
    expect(result.every((w) => w === '****')).toBe(true);
  });

  test('should redact mnemonic words in the middle of text', () => {
    // "test123" is not a BIP39 word, so it breaks the sequence
    const words = ['test123', 'abandon', 'ability', 'able', 'failed'];
    const result = checkAndRedactMnemonicWords(words);
    expect(result).toEqual(['test123', '****', '****', '****', 'failed']);
  });

  test('should redact mnemonic words at the end of text', () => {
    // Use non-BIP39 words at the start
    const words = ['abc123', 'def456', 'abandon', 'ability', 'able'];
    const result = checkAndRedactMnemonicWords(words);
    expect(result).toEqual(['abc123', 'def456', '****', '****', '****']);
  });

  test('should NOT redact less than 3 consecutive mnemonic words', () => {
    // Use non-BIP39 words to break the sequence
    const words = ['xyz123', 'abandon', 'ability', 'xyz456'];
    const result = checkAndRedactMnemonicWords(words);
    // Only 2 consecutive mnemonic words, should NOT be redacted
    expect(result).toEqual(['xyz123', 'abandon', 'ability', 'xyz456']);
  });

  test('should handle multiple separate mnemonic sequences', () => {
    // Note: "error" is actually a BIP39 word, so use "failed" instead
    const words = [
      'abandon',
      'ability',
      'able',
      'failed',
      'about',
      'above',
      'absent',
    ];
    const result = checkAndRedactMnemonicWords(words);
    expect(result).toEqual([
      '****',
      '****',
      '****',
      'failed',
      '****',
      '****',
      '****',
    ]);
  });

  test('should handle empty array', () => {
    expect(checkAndRedactMnemonicWords([])).toEqual([]);
  });

  test('should handle non-array input', () => {
    expect(checkAndRedactMnemonicWords(null as any)).toBe(null);
    expect(checkAndRedactMnemonicWords(undefined as any)).toBe(undefined);
  });

  test('should be case-insensitive', () => {
    const words = ['ABANDON', 'Ability', 'able'];
    const result = checkAndRedactMnemonicWords(words);
    expect(result).toEqual(['****', '****', '****']);
  });
});

describe('sanitizeText', () => {
  test('should sanitize private key in error message', () => {
    const text = `Failed to sign: ${TEST_ETH_PRIVATE_KEY}`;
    const result = sanitizeText(text);
    expect(result).toBe('Failed to sign: ****');
  });

  test('should sanitize quoted sensitive JSON values', () => {
    const result = sanitizeText(
      '{"password":"hunter2","token":"opaque-short-token","safe":"value"}',
    );
    expect(result).not.toContain('hunter2');
    expect(result).not.toContain('opaque-short-token');
  });

  test('should sanitize bearer authorization values before credential labels', () => {
    const result = sanitizeText('Authorization: Bearer opaque-short-token');
    expect(result).not.toContain('opaque-short-token');
  });

  test('should sanitize sensitive mnemonic arrays and seed keys', () => {
    const mnemonicArray = sanitizeText(
      '{"mnemonic":["abandon","ability","able"]}',
    );
    const seedArray = sanitizeText('{"seed":["abandon","ability","able"]}');
    for (const result of [mnemonicArray, seedArray]) {
      expect(result).not.toContain('abandon');
      expect(result).not.toContain('ability');
      expect(result).not.toContain('able');
    }
  });

  test('should sanitize multiline sensitive arrays with diagnostic prefixes', () => {
    const result = sanitizeText(`Error: {"mnemonic": [
      "abandon",
      "ability",
      "able"
    ]}`);
    expect(result).not.toContain('abandon');
    expect(result).not.toContain('ability');
    expect(result).not.toContain('able');
  });

  test('should sanitize quoted credentials containing the other quote type', () => {
    const result = sanitizeText('{"password":"hunter\'s2"}');
    expect(result).not.toContain("hunter's2");
  });

  test('should sanitize mnemonic in error message', () => {
    const text = `Invalid mnemonic: ${TEST_MNEMONIC_3}`;
    const result = sanitizeText(text);
    expect(result).toBe('Invalid mnemonic: **** **** ****');
  });

  test('should sanitize both private key and mnemonic', () => {
    const text = `Key: ${TEST_RAW_HEX_KEY} Mnemonic: ${TEST_MNEMONIC_3}`;
    const result = sanitizeText(text);
    expect(result).toBe('Key: **** Mnemonic: **** **** ****');
  });

  test('should NOT modify normal error messages', () => {
    const text = 'Network error: connection timeout';
    const result = sanitizeText(text);
    expect(result).toBe(text);
  });

  test('should handle empty string', () => {
    expect(sanitizeText('')).toBe('');
  });

  test('should handle non-string input', () => {
    expect(sanitizeText(null as any)).toBe(null);
    expect(sanitizeText(undefined as any)).toBe(undefined);
  });

  test('should redact words longer than 20 characters', () => {
    // Create a word that is exactly 21 characters (> 20)
    const longWord = 'a'.repeat(21);
    const text = `Error with token ${longWord} in request`;
    const result = sanitizeText(text);
    expect(result).toBe('Error with token *** in request');
  });

  test('should NOT redact words exactly 20 characters', () => {
    // Create a word that is exactly 20 characters
    const exactWord = 'a'.repeat(20);
    const text = `Token is ${exactWord} here`;
    const result = sanitizeText(text);
    expect(result).toBe(text); // Should not be modified
  });

  test('should redact multiple long words', () => {
    const longWord1 = 'abcdefghijklmnopqrstuvwxyz'; // 26 chars
    const longWord2 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; // 26 chars
    const text = `First: ${longWord1} Second: ${longWord2}`;
    const result = sanitizeText(text);
    expect(result).toBe('First: *** Second: ***');
  });

  test('should redact long words that look like tokens or API keys', () => {
    const apiKey = 'fake_test_ef456ghi789jkl012mno345';
    const text = `API call failed with key ${apiKey}`;
    const result = sanitizeText(text);
    expect(result).toBe('API call failed with key ***');
  });
});

describe('sanitizeStacktrace', () => {
  test('should sanitize string variables in stacktrace', () => {
    const stacktrace: any = {
      frames: [
        {
          vars: {
            privateKey: TEST_ETH_PRIVATE_KEY,
            normalVar: 'hello',
          },
        },
      ],
    };
    sanitizeStacktrace(stacktrace);
    expect(stacktrace.frames[0].vars.privateKey).toBe('****');
    expect(stacktrace.frames[0].vars.normalVar).toBe('hello');
  });

  test('should redact objects containing sensitive data', () => {
    // Object with private key as a space-separated value
    const stacktrace: any = {
      frames: [
        {
          vars: {
            config: { key: `secret ${TEST_ETH_PRIVATE_KEY} data` },
          },
        },
      ],
    };
    sanitizeStacktrace(stacktrace);
    expect(stacktrace.frames[0].vars.config).toBe('[REDACTED]');
  });

  test('should sanitize context_line with space-separated key', () => {
    // Key must be space-separated to be detected
    const stacktrace: any = {
      frames: [
        {
          context_line: `const key = ${TEST_RAW_HEX_KEY} // private`,
        },
      ],
    };
    sanitizeStacktrace(stacktrace);
    expect(stacktrace.frames[0].context_line).toBe(
      'const key = **** // private',
    );
  });

  test('should sanitize pre_context and post_context', () => {
    // Mnemonic and keys must be space-separated to be detected
    // Note: "end" is a BIP39 word, use "xyz" instead
    const stacktrace: any = {
      frames: [
        {
          pre_context: [`mnemonic: ${TEST_MNEMONIC_3} xyz`],
          post_context: [`key: ${TEST_ETH_PRIVATE_KEY} xyz`],
        },
      ],
    };
    sanitizeStacktrace(stacktrace);
    expect(stacktrace.frames[0].pre_context[0]).toBe(
      'mnemonic: **** **** **** xyz',
    );
    expect(stacktrace.frames[0].post_context[0]).toBe('key: **** xyz');
  });

  test('should handle undefined stacktrace', () => {
    expect(() => sanitizeStacktrace(undefined)).not.toThrow();
  });

  test('should handle stacktrace without frames', () => {
    expect(() => sanitizeStacktrace({} as any)).not.toThrow();
  });

  test('should handle frames without vars', () => {
    const stacktrace: any = {
      frames: [{ filename: 'test.js' }],
    };
    expect(() => sanitizeStacktrace(stacktrace)).not.toThrow();
  });
});

describe('integration: full error sanitization', () => {
  test('should sanitize complex error with mnemonic leak', () => {
    const errorMessage = `Wallet creation failed. Seed: ${TEST_MNEMONIC_12}. Please try again.`;
    const result = sanitizeText(errorMessage);
    // Note: 'accident.' (with period) doesn't match BIP39 wordlist, so only 11 words are redacted
    expect(result).toBe(
      'Wallet creation failed. Seed: **** **** **** **** **** **** **** **** **** **** **** accident. Please try again.',
    );
  });

  test('should sanitize error with multiple private keys', () => {
    const errorMessage = `Keys: ${TEST_ETH_PRIVATE_KEY} and ${TEST_RAW_HEX_KEY}`;
    const result = sanitizeText(errorMessage);
    expect(result).toBe('Keys: **** and ****');
  });

  test('should handle real-world error format', () => {
    const errorMessage = `TransactionError: Failed to sign transaction with key 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef for address 0x1234`;
    const result = sanitizeText(errorMessage);
    // Private key is redacted, short address is preserved
    expect(result).toBe(
      'TransactionError: Failed to sign transaction with key **** for address 0x1234',
    );
  });
});

describe('isFilterErrorAndSkipSentry', () => {
  describe('filter by error type', () => {
    test('should filter AxiosError', () => {
      expect(isFilterErrorAndSkipSentry({ type: 'AxiosError' })).toBe(true);
    });

    test('should filter HTTPClientError', () => {
      expect(isFilterErrorAndSkipSentry({ type: 'HTTPClientError' })).toBe(
        true,
      );
    });

    test('should filter OneKeyError types', () => {
      // Test via function behavior, not constant
      expect(isFilterErrorAndSkipSentry({ type: 'OneKeyError' })).toBe(true);
      expect(isFilterErrorAndSkipSentry({ type: 'OneKeyLocalError' })).toBe(
        true,
      );
    });

    test('should NOT filter unknown error types', () => {
      expect(isFilterErrorAndSkipSentry({ type: 'UnknownError' })).toBe(false);
      expect(isFilterErrorAndSkipSentry({ type: 'TypeError' })).toBe(false);
    });
  });

  describe('filter by error value', () => {
    test('should filter AbortError: AbortError', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'AbortError: AbortError',
        }),
      ).toBe(true);
    });

    test('should filter cancel timeout', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'cancel timeout',
        }),
      ).toBe(true);
    });

    test('should NOT filter unknown error values', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'Unknown error message',
        }),
      ).toBe(false);
    });

    test('should filter other known error values', () => {
      // Test via function behavior, not constant
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'AbortError: AbortError',
        }),
      ).toBe(true);
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'cancel timeout',
        }),
      ).toBe(true);
    });
  });

  describe('edge cases', () => {
    test('should return false for undefined error', () => {
      expect(isFilterErrorAndSkipSentry(undefined)).toBe(false);
    });

    test('should return false for empty error object', () => {
      expect(isFilterErrorAndSkipSentry({})).toBe(false);
    });

    test('should return false for error with only value (non-matching)', () => {
      expect(isFilterErrorAndSkipSentry({ value: 'Some random error' })).toBe(
        false,
      );
    });

    test('should return false for error with only type (non-matching)', () => {
      expect(isFilterErrorAndSkipSentry({ type: 'RandomType' })).toBe(false);
    });
  });

  describe('desktop-specific filters', () => {
    const originalIsDesktop = platformEnv.isDesktop;

    beforeEach(() => {
      // Mock platformEnv.isDesktop to true for desktop-specific tests
      (platformEnv as { isDesktop: boolean }).isDesktop = true;
    });

    afterEach(() => {
      // Restore original value
      (platformEnv as { isDesktop: boolean }).isDesktop =
        originalIsDesktop ?? false;
    });

    test('should filter CustomElementRegistry errors on desktop', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: `Failed to execute 'define' on 'CustomElementRegistry': some error`,
        }),
      ).toBe(true);
    });

    test('should filter ERR_CONNECTION_CLOSED + GUEST_VIEW_MANAGER_CALL on desktop', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value:
            'Error invoking remote method GUEST_VIEW_MANAGER_CALL: Error: ERR_CONNECTION_CLOSED (-100)',
        }),
      ).toBe(true);
    });

    test('should NOT filter ERR_CONNECTION_CLOSED without GUEST_VIEW_MANAGER_CALL', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'ERR_CONNECTION_CLOSED (-100)',
        }),
      ).toBe(false);
    });

    test('should NOT filter GUEST_VIEW_MANAGER_CALL without ERR_CONNECTION_CLOSED', () => {
      expect(
        isFilterErrorAndSkipSentry({
          type: 'Error',
          value: 'Error invoking remote method GUEST_VIEW_MANAGER_CALL',
        }),
      ).toBe(false);
    });
  });
});

describe('sanitizeSensitiveNavigationBreadcrumb', () => {
  test('drops the query of the hosted checkout return route', () => {
    expect(
      sanitizeSensitiveNavigationBreadcrumb({
        category: 'navigation',
        data: {
          from: '/prime/purchase-complete?app_user_id=user-1',
          to: 'https://app.onekey.so/prime/purchase-complete/?app_user_id=u#x',
        },
      }).data,
    ).toEqual({
      from: '/prime/purchase-complete',
      to: 'https://app.onekey.so/prime/purchase-complete/',
    });
  });

  test('keeps other navigation and non-navigation breadcrumbs', () => {
    const navigation = {
      category: 'navigation',
      data: { from: '/market?tab=1', to: '/prime/redeem?code=1' },
    };
    expect(sanitizeSensitiveNavigationBreadcrumb(navigation).data).toEqual(
      navigation.data,
    );
    const fetchBreadcrumb = {
      category: 'fetch',
      data: { url: '/prime/purchase-complete?app_user_id=user-1' },
    };
    expect(sanitizeSensitiveNavigationBreadcrumb(fetchBreadcrumb)).toBe(
      fetchBreadcrumb,
    );
  });
});

describe('sanitizeSensitiveHttpBreadcrumb', () => {
  // secp256k1 private key 1: as text it has the form of a token contract.
  const hex64 = `${'0'.repeat(63)}1`;
  const detailUrl = 'https://swap.onekey.so/swap/v1/token/detail';
  const redact = (data: Record<string, unknown>) =>
    sanitizeSensitiveHttpBreadcrumb({ category: 'xhr', data }).data;

  test('redacts a 32-byte hex contract address of a token detail request', () => {
    expect(
      redact({
        method: 'GET',
        status_code: 200,
        url: `${detailUrl}?protocol=Swap&networkId=aptos--1&contractAddress=0x${hex64}&currency=usd`,
      }),
    ).toEqual({
      method: 'GET',
      status_code: 200,
      url: `${detailUrl}?protocol=Swap&networkId=aptos--1&contractAddress=****&currency=usd`,
    });
  });

  test.each([
    ['without a prefix', hex64],
    ['with an upper-case prefix', `0X${hex64.toUpperCase()}`],
  ])('redacts it %s, as the first or the last field', (_, value) => {
    expect(
      redact({
        url: `${detailUrl}?contractAddress=${value}&networkId=near--0`,
      }),
    ).toEqual({ url: `${detailUrl}?contractAddress=****&networkId=near--0` });
    expect(
      redact({
        url: `${detailUrl}?networkId=near--0&contractAddress=${value}`,
      }),
    ).toEqual({ url: `${detailUrl}?networkId=near--0&contractAddress=****` });
  });

  test('redacts it in a query kept beside the URL', () => {
    expect(
      redact({
        url: detailUrl,
        'http.query': `?networkId=aptos--1&contractAddress=0x${hex64}`,
      }),
    ).toEqual({
      url: detailUrl,
      'http.query': '?networkId=aptos--1&contractAddress=****',
    });
  });

  test('keeps other contract addresses and other requests', () => {
    const evmContract = {
      category: 'xhr',
      data: {
        url: `${detailUrl}?networkId=evm--1&contractAddress=0xdac17f958d2ee523a2206206994597c13d831ec7`,
      },
    };
    expect(sanitizeSensitiveHttpBreadcrumb(evmContract)).toEqual(evmContract);
    const longerHex = {
      category: 'xhr',
      data: { url: `${detailUrl}?contractAddress=0x${hex64}00` },
    };
    expect(sanitizeSensitiveHttpBreadcrumb(longerHex)).toEqual(longerHex);
    const otherRequest = {
      category: 'fetch',
      data: {
        url: `https://swap.onekey.so/swap/v1/quote?contractAddress=0x${hex64}`,
      },
    };
    expect(sanitizeSensitiveHttpBreadcrumb(otherRequest)).toBe(otherRequest);
    const navigation = { category: 'navigation', data: { to: '/swap' } };
    expect(sanitizeSensitiveHttpBreadcrumb(navigation)).toBe(navigation);
    const noData = { category: 'ui.click', message: 'button' };
    expect(sanitizeSensitiveHttpBreadcrumb(noData)).toBe(noData);
  });
});

describe('buildBasicOptions', () => {
  test('records a contract lookup without its 32-byte hex', () => {
    // secp256k1 private key 1
    const hex64 = `0x${'0'.repeat(63)}1`;
    const options = buildBasicOptions({ onError: jest.fn() });
    const recorded = options.beforeBreadcrumb({
      category: 'xhr',
      data: {
        method: 'GET',
        url: `https://swap.onekey.so/swap/v1/token/detail?networkId=aptos--1&contractAddress=${hex64}`,
      },
    });

    expect(JSON.stringify(recorded)).not.toContain(hex64.slice(2));
    expect(recorded.data?.url).toBe(
      'https://swap.onekey.so/swap/v1/token/detail?networkId=aptos--1&contractAddress=****',
    );
  });

  test('should return config object with correct properties', () => {
    const onError = jest.fn();
    const options = buildBasicOptions({ onError });

    expect(options.enabled).toBe(true);
    expect(options.sendDefaultPii).toBe(false);
    expect(options.maxBreadcrumbs).toBe(100);
    expect(options.tracesSampleRate).toBe(0);
    expect(options.profilesSampleRate).toBe(0);
    expect(typeof options.beforeSend).toBe('function');
  });

  describe('beforeSend', () => {
    const callBeforeSend = (
      options: ReturnType<typeof buildBasicOptions>,
      event: any,
    ) => {
      if (options.beforeSend) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return
        return options.beforeSend(event, {});
      }
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return event;
    };

    test('drops only the superseded home token cancellation and keeps its local log', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event = {
        exception: {
          values: [
            {
              type: 'CanceledError',
              value: 'Home token request superseded',
            },
          ],
        },
      };

      expect(callBeforeSend(options, event)).toBeNull();
      expect(onError).toHaveBeenCalledWith(
        'Home token request superseded',
        undefined,
      );
    });

    test.each([
      ['CanceledError', 'Another request was canceled'],
      ['TypeError', 'Home token request superseded'],
      ['Error', 'Home token request superseded'],
      ['Error', 'java.net.SocketTimeoutException: request failed'],
    ])('keeps %s: %s', (type, value) => {
      const options = buildBasicOptions({ onError: jest.fn() });
      const event = { exception: { values: [{ type, value }] } };

      expect(callBeforeSend(options, event)).toBe(event);
    });

    test('should sanitize error message and call onError callback', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              value: `Error with key ${TEST_ETH_PRIVATE_KEY}`,
              stacktrace: { frames: [] },
            },
          ],
        },
      };

      void callBeforeSend(options, event);

      expect(event.exception.values[0].value).toBe('Error with key ****');
      expect(onError).toHaveBeenCalledWith('Error with key ****', {
        frames: [],
      });
    });

    test('should sanitize stacktrace variables', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              value: 'Test error',
              stacktrace: {
                frames: [
                  {
                    vars: {
                      secret: TEST_ETH_PRIVATE_KEY,
                    },
                  },
                ],
              },
            },
          ],
        },
      };

      void callBeforeSend(options, event);

      expect(event.exception.values[0].stacktrace.frames[0].vars.secret).toBe(
        '****',
      );
      expect(onError.mock.calls[0][1].frames[0].vars.secret).toBe('****');
    });

    test('should sanitize stacktrace variables without an exception message', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              stacktrace: {
                frames: [
                  {
                    vars: {
                      secret: TEST_ETH_PRIVATE_KEY,
                    },
                  },
                ],
              },
            },
          ],
        },
      };

      void callBeforeSend(options, event);

      expect(event.exception.values[0].stacktrace.frames[0].vars.secret).toBe(
        '****',
      );
      expect(onError).not.toHaveBeenCalled();
    });

    test('should sanitize credentials, addresses, URLs, emails, and short mnemonic sequences', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              value:
                'password=hunter2 abandon, ability, able https://example.com/path?token=abc user@example.com 0x0123456789abcdef0123456789abcdef01234567',
            },
          ],
        },
      };

      void callBeforeSend(options, event);

      expect(event.exception.values[0].value).toBe(
        'password=**** ****, ****, **** **** **** ****',
      );
    });

    test('should filter breadcrumbs with sentry.event category and error level', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: { values: [] },
        breadcrumbs: [
          { category: 'sentry.event', level: 'info' },
          { category: 'navigation', level: 'info' },
          { category: 'http', level: 'error' },
          { category: 'console', level: 'info' },
        ],
      };

      const result = callBeforeSend(options, event);

      expect(result).not.toBeNull();
      expect(event.breadcrumbs).toEqual([
        { category: 'navigation', level: 'info' },
        { category: 'console', level: 'info' },
      ]);
    });

    test('should return null for filtered error types', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              type: 'AxiosError',
              value: 'Network error',
            },
          ],
        },
      };

      const result = callBeforeSend(options, event);

      expect(result).toBeNull();
    });

    test('should return null when hint.originalException is a filtered OneKeyError subclass or SNI cancellation', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              type: 'java.io.InterruptedIOException',
              value: 'timeout',
            },
          ],
        },
      };

      expect(
        options.beforeSend?.(event, {
          originalException: {
            name: 'Error',
            className: 'OneKeyError',
            cause: {
              name: 'java.io.InterruptedIOException',
              message: 'timeout',
            },
          },
        }),
      ).toBeNull();
      expect(
        options.beforeSend?.(event, {
          originalException: {
            name: 'SniRequestCancelledError',
            code: 'SNI_CANCELLED',
          },
        }),
      ).toBeNull();
    });

    test.each([
      { code: 4001, message: 'User rejected the request.' },
      { code: 4001, message: 'Reject Session' },
      { code: 5000, message: 'User rejected. User rejected the request.' },
      { name: 'BackgroundThreadError', code: 4001, message: 'User Reject' },
      { code: 0, message: 'Proposal expired' },
      new Error('Proposal expired'),
      new Error('Purchase was cancelled.'),
      new Error('User canceled'),
      new Error('User cancelled'),
      { name: 'ImageCropPickerError', code: 'E_PICKER_CANCELLED' },
      {
        name: 'ImageCropPickerError',
        message: 'User cancelled image selection',
      },
      {
        name: 'UnwrappedIpcError',
        data: { revenueCat: true, userCancelled: true },
      },
    ])(
      'drops explicit user cancellations passed as the original error',
      (originalException) => {
        const onError = jest.fn();
        const options = buildBasicOptions({ onError });
        const event = {
          type: undefined,
          exception: {
            values: [{ type: 'Error', value: 'captured rejection' }],
          },
        };
        expect(options.beforeSend?.(event, { originalException })).toBeNull();
        expect(onError).toHaveBeenCalledTimes(1);
      },
    );

    test.each([
      { code: 4001, message: 'Requested chains are not supported' },
      { code: -32_603, message: 'RPC internal error' },
      { code: 0, message: 'Unexpected session response' },
      { code: 4001, message: 'Proposal expired' },
      { name: 'ApiRequestError', message: 'Referrer already set' },
      { code: 1, message: 'Store connection failed' },
      { name: 'BleError', message: 'Operation was cancelled' },
      {
        name: 'ImageCropPickerError',
        code: 'E_CANNOT_SAVE_IMAGE',
        message: 'User cancelled image selection',
      },
      { name: 'Error', code: 'NETWORK_ERROR', message: 'User canceled' },
      new Error('Store connection failed', {
        cause: new Error('Purchase was cancelled.'),
      }),
    ])(
      'keeps genuine errors and ambiguous cancellation codes',
      (originalException) => {
        const options = buildBasicOptions({ onError: jest.fn() });
        const event = {
          type: undefined,
          exception: {
            values: [{ type: 'Error', value: 'captured rejection' }],
          },
        };
        expect(options.beforeSend?.(event, { originalException })).toBe(event);
      },
    );

    test('filters the exact user rejection after normalization without a hint', () => {
      const options = buildBasicOptions({ onError: jest.fn() });
      expect(
        options.beforeSend?.(
          {
            type: undefined,
            exception: {
              values: [
                {
                  type: 'UserRejectedRequestError',
                  value: 'User rejected the request.',
                },
              ],
            },
          },
          {},
        ),
      ).toBeNull();
    });

    describe('extension view transition cancellations', () => {
      const wasExtension = platformEnv.isExtension;
      const skippedTransition = 'AbortError: Transition was skipped';
      const transitionCancellation =
        'InvalidStateError: Transition was aborted because of invalid state. Document hidden';

      beforeEach(() => {
        platformEnv.isExtension = true;
      });

      afterEach(() => {
        platformEnv.isExtension = wasExtension;
      });

      const makeEvent = (...values: { type: string; value: string }[]) => ({
        type: undefined,
        exception: { values },
      });

      test.each([
        skippedTransition,
        'AbortError: Transition was skipped. New ViewTransition started',
        'InvalidStateError: Transition was aborted because of invalid state',
        transitionCancellation,
      ])('drops the known primary cancellation %s', (value) => {
        const onError = jest.fn();
        const options = buildBasicOptions({ onError });
        const event = makeEvent({ type: 'Error', value });
        expect(options.beforeSend?.(event, {})).toBeNull();
        expect(onError.mock.calls).toEqual([[value, undefined]]);
      });

      test.each([
        { isExtension: false, type: 'Error', value: transitionCancellation },
        { isExtension: true, type: 'AbortError', value: skippedTransition },
        {
          isExtension: true,
          type: 'Error',
          value: 'AbortError: The connection was closed.',
        },
        {
          isExtension: true,
          type: 'Error',
          value: `${skippedTransition} during initialization`,
        },
      ])(
        'keeps $type with message $value (extension: $isExtension)',
        (input) => {
          const { isExtension, type, value } = input;
          platformEnv.isExtension = isExtension;
          const onError = jest.fn();
          const options = buildBasicOptions({ onError });
          const event = makeEvent({ type, value });
          expect(options.beforeSend?.(event, {})).toBe(event);
          expect(onError.mock.calls).toEqual([[value, undefined]]);
        },
      );

      test.each([
        { primaryCancellation: false, withHint: false },
        { primaryCancellation: false, withHint: true },
        { primaryCancellation: true, withHint: false },
        { primaryCancellation: true, withHint: true },
      ])(
        'logs the sanitized chain (primary cancellation: $primaryCancellation, hint: $withHint)',
        ({ primaryCancellation, withHint }) => {
          const onError = jest.fn();
          const options = buildBasicOptions({ onError });
          const failure = 'Failed to initialize wallet token=fixture';
          const values = primaryCancellation
            ? [failure, skippedTransition]
            : [skippedTransition, failure];
          const exceptions = values.map((value) => ({
            type: 'Error',
            value,
            stacktrace: { frames: [{ vars: { value: 'token=fixture' } }] },
          }));
          const event = { type: undefined, exception: { values: exceptions } };
          const hint = withHint
            ? {
                originalException: new Error(values[1], {
                  cause: new Error(values[0]),
                }),
              }
            : {};
          expect(options.beforeSend?.(event, hint)).toBe(
            primaryCancellation ? null : event,
          );
          expect(exceptions.map(({ value }) => value)).toEqual(
            values.map((value) => value.replace('token=fixture', 'token=****')),
          );
          expect(
            exceptions.map(({ stacktrace }) => stacktrace.frames[0].vars.value),
          ).toEqual(['token=****', 'token=****']);
          expect(onError.mock.calls).toEqual(
            exceptions.map(({ value, stacktrace }) => [value, stacktrace]),
          );
        },
      );
    });

    test('keeps a local log for the SDK polling stop and drops its Sentry event', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const originalException = ERRORS.TypedError(
        HardwareErrorCode.PollingStop,
      );
      const event = {
        type: undefined,
        exception: {
          values: [{ type: 'HardwareError', value: 'Polling stop' }],
        },
      };
      expect(options.beforeSend?.(event, { originalException })).toBeNull();
      expect(onError).toHaveBeenCalledWith('Polling stop', undefined);
    });

    test.each([
      undefined,
      new Error('Polling stop'),
      ERRORS.TypedError(HardwareErrorCode.PollingTimeout, 'Polling stop'),
      ERRORS.TypedError(HardwareErrorCode.PollingStop, 'Connection failed'),
      new Error('Connection failed', {
        cause: ERRORS.TypedError(HardwareErrorCode.PollingStop),
      }),
    ])(
      'keeps unverified polling stops and polling failures',
      (originalException) => {
        const options = buildBasicOptions({ onError: jest.fn() });
        const event = {
          type: undefined,
          exception: {
            values: [{ type: 'HardwareError', value: 'Polling stop' }],
          },
        };
        expect(options.beforeSend?.(event, { originalException })).toBe(event);
      },
    );

    test('does not forward expected cancellations from WebEmbed to the host', () => {
      const wasWebEmbed = platformEnv.isWebEmbed;
      platformEnv.isWebEmbed = true;
      try {
        const onError = jest.fn();
        const options = buildBasicOptions({ onError });
        expect(
          options.beforeSend?.(
            {
              type: undefined,
              exception: {
                values: [{ type: 'Error', value: 'Purchase was cancelled.' }],
              },
            },
            {},
          ),
        ).toBeNull();
        expect(onError).not.toHaveBeenCalled();
      } finally {
        platformEnv.isWebEmbed = wasWebEmbed;
      }
    });

    test('drops the tray guard but retains other desktop IPC errors', () => {
      const wasDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const onError = jest.fn();
        const options = buildBasicOptions({ onError });
        const makeEvent = (value: string) => ({
          type: undefined,
          exception: { values: [{ type: 'Error', value }] },
        });
        expect(
          options.beforeSend?.(
            makeEvent(
              'DESKTOP_API_CALL not available in tray renderer: system.getSystemInfo',
            ),
            {},
          ),
        ).toBeNull();
        expect(onError).toHaveBeenCalledTimes(1);
        const failure = makeEvent(
          'DESKTOP_API_CALL: disallowed method "getSecret"',
        );
        expect(options.beforeSend?.(failure, {})).toBe(failure);
        const wrappedFailure = {
          type: undefined,
          exception: {
            values: [
              {
                type: 'Error',
                value:
                  'DESKTOP_API_CALL not available in tray renderer: system.getSystemInfo',
              },
              { type: 'Error', value: 'Failed to initialize wallet' },
            ],
          },
        };
        expect(options.beforeSend?.(wrappedFailure, {})).toBe(wrappedFailure);
      } finally {
        platformEnv.isDesktop = wasDesktop;
      }
    });

    test('keeps the first MAS sender rejection per IPC method and drops repeats for one minute', () => {
      const wasMas = platformEnv.isMas;
      platformEnv.isMas = true;
      const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
      try {
        const options = buildBasicOptions({ onError: jest.fn() });
        const event = () => ({
          type: undefined,
          exception: {
            values: [
              {
                type: 'UnwrappedIpcError',
                value: 'DESKTOP_API_CALL is only allowed from the main window',
              },
            ],
          },
        });
        const send = (ipcMethod: string) =>
          options.beforeSend?.(event(), {
            originalException: { ipcModule: 'system', ipcMethod },
          });
        expect(send('getSystemInfo')).not.toBeNull();
        expect(send('getSystemInfo')).toBeNull();
        expect(send('restore')).not.toBeNull();
        clock.mockReturnValue(61_000);
        expect(send('getSystemInfo')).not.toBeNull();
      } finally {
        clock.mockRestore();
        platformEnv.isMas = wasMas;
      }
    });

    test('should forward web-embed exceptions locally and drop the Sentry event', () => {
      const previousIsWebEmbed = platformEnv.isWebEmbed;
      platformEnv.isWebEmbed = true;
      try {
        const onError = jest.fn();
        const options = buildBasicOptions({ onError });
        const event: any = {
          exception: {
            values: [
              {
                value: `Secret: ${TEST_MNEMONIC_3}`,
              },
            ],
          },
        };

        const result = callBeforeSend(options, event);

        expect(result).toBeNull();
        expect(onError).toHaveBeenCalledWith(
          'Secret: **** **** ****',
          undefined,
        );
      } finally {
        platformEnv.isWebEmbed = previousIsWebEmbed;
      }
    });

    test('should handle event without exception values', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        message: 'Simple message',
      };

      const result = callBeforeSend(options, event);

      expect(result).toBe(event);
      expect(onError).not.toHaveBeenCalled();
    });

    test('should handle exception value without stacktrace', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        exception: {
          values: [
            {
              value: `Secret: ${TEST_MNEMONIC_3}`,
            },
          ],
        },
      };

      void callBeforeSend(options, event);

      expect(event.exception.values[0].value).toBe('Secret: **** **** ****');
      expect(onError).toHaveBeenCalledWith('Secret: **** **** ****', undefined);
    });

    describe('request breadcrumb URLs keep only their host, and three path parts on the OneKey API', () => {
      const checkHostUrl = (pageUrl: string) =>
        `https://utility.onekeycn.com/utility/v1/discover/check-host?url=${pageUrl}&from=app`;
      const sanitizeRequestUrls = (urls: string[]) => {
        const options = buildBasicOptions({ onError: jest.fn() });
        const result = callBeforeSend(options, {
          breadcrumbs: urls.map((url) => ({
            type: 'http',
            category: 'xhr',
            data: { method: 'GET', url, status_code: 200 },
          })),
        }) as { breadcrumbs: { data: Record<string, unknown> }[] };
        expect(result.breadcrumbs.map(({ data }) => data.method)).toEqual(
          urls.map(() => 'GET'),
        );
        return result.breadcrumbs.map(({ data }) => data.url);
      };

      test.each([
        [
          'a search query',
          `https://utility.onekeycn.com/utility/v1/help-center/search?keyword=${encodeURIComponent(
            TEST_MNEMONIC_12,
          )}&limit=5`,
          'https://utility.onekeycn.com/utility/v1/help-center',
        ],
        [
          'wallet identifiers in the query',
          'https://swap.onekeycn.com/swap/v1/tokens?networkId=btc--0&keywords=abc&accountAddress=bc1qexample&accountXpub=xpub6Example',
          'https://swap.onekeycn.com/swap/v1/tokens',
        ],
        [
          'the path after its first three parts',
          'https://prime.onekeycn.com/prime/v1/user/device/device-1',
          'https://prime.onekeycn.com/prime/v1/user',
        ],
        [
          'the path of another host',
          'https://rpc.example.com:8545/v2/key-1',
          'https://rpc.example.com:8545',
        ],
        [
          'a fragment',
          'https://example.com/page#access_token=abc',
          'https://example.com',
        ],
        [
          'a user name and password',
          'https://user:pass@example.com/v1?q=x',
          'https://example.com',
        ],
        [
          'a user name that holds an `@`',
          'https://alice@example.com:pass@example.com/v1?q=x',
          'https://example.com',
        ],
        [
          'a login written without `//`',
          'https:user:pass@example.com/v1?q=x',
          'https://example.com',
        ],
        [
          'a relative URL',
          '/utility/v2/market/search?Query=abandon%20ability#top',
          '<redacted-url>',
        ],
        [
          // The Perps guide search opens this page in the browser, whose risk
          // check sends it as the `url` parameter (as axios encodes it).
          'the help center page sent to the risk check in the query',
          checkHostUrl(
            encodeURIComponent(
              `https://help.onekey.so?q=${encodeURIComponent(TEST_MNEMONIC_12)}`,
            ).replace(/%3A/g, ':'),
          ),
          'https://utility.onekeycn.com/utility/v1/discover',
        ],
      ])('drops %s', (_name, url, recorded) => {
        expect(sanitizeRequestUrls([url])).toEqual([recorded]);
      });

      test('drops opaque URLs sent as a parameter with the rest of the query', () => {
        expect(
          sanitizeRequestUrls(
            [
              'blob:https:%2F%2Fexample.com%2Fid%3Fq%3Dsecret',
              'mailto:a%40b.com%3Fsubject%3Dsecret',
              'myapp:%2F%2Fhost%2Fpath%3Fq%3Dsecret',
              'wc:topic%402%3FsymKey%3Dsecret',
            ].map(checkHostUrl),
          ),
        ).toEqual(
          Array.from(
            { length: 4 },
            () => 'https://utility.onekeycn.com/utility/v1/discover',
          ),
        );
      });

      test('reads an encoded `?` or `#` as a part of the path', () => {
        expect(
          sanitizeRequestUrls([
            'https://utility.onekeycn.com/utility/v1/a%3Fb/c',
            'https://utility.onekeycn.com/utility/v1/a%23b/c',
          ]),
        ).toEqual([
          'https://utility.onekeycn.com/utility/v1/a%3Fb',
          'https://utility.onekeycn.com/utility/v1/a%23b',
        ]);
      });

      test.each(['xhr', 'fetch', 'electron.net'])(
        'cuts the URL of %s breadcrumbs recorded without a type',
        (category) => {
          const options = buildBasicOptions({ onError: jest.fn() });
          const breadcrumb = (url: string) => ({
            category,
            data: { method: 'GET', url, status_code: 200 },
          });

          const result = callBeforeSend(options, {
            breadcrumbs: [
              breadcrumb(
                'https://utility.onekeycn.com/utility/v2/market/search?Query=abandon%20ability#top',
              ),
            ],
          });

          expect(result.breadcrumbs).toEqual([
            breadcrumb('https://utility.onekeycn.com/utility/v2/market'),
          ]);
        },
      );

      // Node's fetch in the desktop main process records the URL without its
      // query, and the query and fragment in fields of their own.
      test('drops a query and fragment kept beside the URL, in every breadcrumb', () => {
        const options = buildBasicOptions({ onError: jest.fn() });
        const query = `?q=${encodeURIComponent(TEST_MNEMONIC_12)}`;

        const result = callBeforeSend(options, {
          breadcrumbs: [
            {
              type: 'http',
              category: 'http',
              data: {
                url: 'https://utility.onekeycn.com/utility/v1/search',
                'http.method': 'GET',
                'http.query': query,
                'http.fragment': '#access_token=abc',
                status_code: 200,
              },
            },
            {
              category: 'navigation',
              data: { from: 'Home', to: 'Search', 'http.query': query },
            },
          ],
        });

        expect(result.breadcrumbs).toEqual([
          {
            type: 'http',
            category: 'http',
            data: {
              url: 'https://utility.onekeycn.com/utility/v1/search',
              'http.method': 'GET',
              status_code: 200,
            },
          },
          { category: 'navigation', data: { from: 'Home', to: 'Search' } },
        ]);
      });
    });

    describe('web page URLs in other breadcrumbs keep only their host', () => {
      // A placeholder transaction ID: the public secp256k1 test key 1.
      const TEST_TXID = `${'0'.repeat(63)}1`;
      // On desktop, Discovery pages are <webview> guests, and the Electron
      // breadcrumbs of their events carry the page URL.
      const discoveryPageBreadcrumb = (url: string) => ({
        type: 'ui',
        category: 'electron',
        message: 'renderer.dom-ready',
        data: { id: 7, url },
      });

      test.each([
        [
          'a transaction ID',
          `https://www.f2pool.com/user/tx-acc?query=${TEST_TXID}`,
          'https://www.f2pool.com',
        ],
        [
          'a transaction ID in the path',
          `https://tx.onekey.so/evm--1/transaction/${TEST_TXID}`,
          'https://tx.onekey.so',
        ],
        [
          'the text typed into the help center search',
          `https://help.onekey.so/?q=${encodeURIComponent(TEST_MNEMONIC_12)}`,
          'https://help.onekey.so',
        ],
        [
          'the address of a blob page',
          'blob:https://example.com/0b9a4a8e-6c1d-4d6c-9f2a-3e0f6b1c2d4e#access_token=abc',
          'blob:',
        ],
        ['the address of an about page', 'about:blank#x', '<redacted-url>'],
      ])('drops %s from a Discovery page', (_name, url, recorded) => {
        const options = buildBasicOptions({ onError: jest.fn() });

        const result = callBeforeSend(options, {
          breadcrumbs: [discoveryPageBreadcrumb(url)],
        });

        expect(result.breadcrumbs).toEqual([discoveryPageBreadcrumb(recorded)]);
      });

      // A scheme added to the ones Discovery opens is covered too.
      test.each(PROTOCOLS_SUPPORTED_TO_OPEN)(
        'drops the path, query and fragment of a page address with %s',
        (protocol) => {
          const options = buildBasicOptions({ onError: jest.fn() });

          const result = callBeforeSend(options, {
            breadcrumbs: [
              discoveryPageBreadcrumb(
                `${protocol}//example.com/${TEST_TXID}?q=${TEST_TXID}#${TEST_TXID}`,
              ),
            ],
          });

          expect(JSON.stringify(result.breadcrumbs)).not.toContain(TEST_TXID);
        },
      );

      test('keeps the host of web pages in from and to', () => {
        const options = buildBasicOptions({ onError: jest.fn() });

        const result = callBeforeSend(options, {
          breadcrumbs: [
            {
              category: 'navigation',
              data: {
                from: 'https://app.onekey.so/swap?accountAddress=bc1qexample',
                to: `https://www.google.com/search?q=${encodeURIComponent(
                  TEST_MNEMONIC_12,
                )}`,
              },
            },
          ],
        });

        expect(result.breadcrumbs).toEqual([
          {
            category: 'navigation',
            data: {
              from: 'https://app.onekey.so',
              to: 'https://www.google.com',
            },
          },
        ]);
      });

      test("leaves the app's own pages and other breadcrumbs as they are", () => {
        const options = buildBasicOptions({ onError: jest.fn() });
        const breadcrumbs = [
          {
            category: 'navigation',
            data: { from: '/market?tab=watchlist', to: '/perps' },
          },
          {
            category: 'navigation',
            data: { from: 'Home', to: 'MarketDetail' },
          },
          // Parses as a URL with the scheme `modal:`.
          {
            category: 'navigation',
            data: { from: 'Modal:Settings', to: 'Main:Home?tab=wallet' },
          },
          {
            category: 'navigation',
            data: {
              from: 'chrome-extension://abcdefghijklmnop/ui-expand-tab.html#/market?tab=watchlist',
              to: 'chrome-extension://abcdefghijklmnop/ui-expand-tab.html#/perps',
            },
          },
          { category: 'ui.click', message: 'button' },
          {
            type: 'ui',
            category: 'electron',
            message: 'browser-window.focus',
            data: { id: 1, url: 'app:///index.html#/market?tab=watchlist' },
          },
          {
            type: 'ui',
            category: 'electron',
            message: 'renderer.dom-ready',
            data: { id: 2, url: 'file:///opt/OneKey/index.html?render=tray' },
          },
        ];

        const result = callBeforeSend(options, { breadcrumbs });

        expect(result.breadcrumbs).toEqual(breadcrumbs);
      });
    });

    test('should drop Sentry breadcrumbs containing Lightning invoice decode URLs', () => {
      const onError = jest.fn();
      const options = buildBasicOptions({ onError });
      const event: any = {
        message: 'Renderer error',
        breadcrumbs: [
          {
            category: 'fetch',
            level: 'info',
            data: {
              url: 'https://api.example/lightning/v1/invoices/decode/lnbc1secretinvoice',
            },
          },
          {
            category: 'xhr',
            level: 'info',
            message: 'GET /lightning/v1/invoices/decode/lnbc1secretinvoice',
          },
          {
            category: 'fetch',
            level: 'info',
            data: { url: 'https://api.example/v1/market/prices' },
          },
        ],
      };

      const result = callBeforeSend(options, event);

      expect(result?.breadcrumbs).toEqual([
        {
          category: 'fetch',
          level: 'info',
          data: { url: 'https://api.example' },
        },
      ]);
    });
  });
});
