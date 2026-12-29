import { endpointsMap } from '../config/endpointsMap';
import { EOneKeyDeepLinkPath } from '../consts/deeplinkConsts';
import platformEnv from '../platformEnv';

import uriUtils, {
  addressIsEnsFormat,
  buildGoogleSearchUrl,
  containsPunycode,
  ensureHttpPrefix,
  ensureHttpsPrefix,
  isIpAddressUrl,
  isLocalhostOrPrivateIpUrl,
  isLocalhostUrl,
  isPublicIpAddressUrl,
  isUrlWithoutProtocol,
  isWebSearchInput,
  parseUrl,
  validateUrl,
} from './uriUtils';

import type { WalletKitTypes } from '@reown/walletkit';

function getVerifiedOrigin(proposal: WalletKitTypes.SessionProposal) {
  return uriUtils.safeGetWalletConnectVerifiedOrigin({
    verifyContext: proposal.verifyContext,
    claimedOrigin: uriUtils.safeGetWalletConnectOrigin(proposal),
  });
}

describe('WalletConnect proposal identity', () => {
  function proposal(
    validation: 'VALID' | 'INVALID' | 'UNKNOWN',
    verifiedOrigin = 'https://help.onekey.so',
  ): WalletKitTypes.SessionProposal {
    return {
      id: 1,
      params: {
        id: 1,
        expiryTimestamp: 2,
        pairingTopic: 'test-pairing',
        relays: [{ protocol: 'irn' }],
        proposer: {
          publicKey: 'test-public-key',
          metadata: {
            name: 'OneKey Support',
            description: '',
            url: 'https://help.onekey.so',
            icons: ['https://help.onekey.so/favicon.ico'],
          },
        },
        requiredNamespaces: {},
        optionalNamespaces: {},
      },
      verifyContext: {
        verified: {
          origin: verifiedOrigin,
          validation,
          verifyUrl: 'https://verify.walletconnect.org',
        },
      },
    };
  }

  it('uses the verified web origin, without URL credentials, path or query', () => {
    expect(
      getVerifiedOrigin(
        proposal('VALID', 'https://user:password@dapp.example:8443/path?q=1'),
      ),
    ).toBe('https://dapp.example:8443');
  });

  it('shows the attested source on mismatch without changing session identity', () => {
    const request = proposal('INVALID', 'https://actual.example');
    expect(getVerifiedOrigin(request)).toBe('https://actual.example');
    expect(uriUtils.safeGetWalletConnectOrigin(request)).toBe(
      'https://help.onekey.so',
    );
  });

  it('does not trust the metadata URL copied into an UNKNOWN context', () => {
    expect(getVerifiedOrigin(proposal('UNKNOWN'))).toBeNull();
  });

  it('does not treat an INVALID context retaining metadata as attested', () => {
    expect(getVerifiedOrigin(proposal('INVALID'))).toBeNull();
  });

  it('does not recover identity from metadata when verification is missing', () => {
    const request = proposal('VALID');
    Reflect.deleteProperty(request, 'verifyContext');
    expect(getVerifiedOrigin(request)).toBeNull();
  });

  it.each([
    '',
    'not a URL',
    'null',
    // oxlint-disable-next-line no-script-url -- Untrusted protocol regression fixture.
    'javascript:alert(1)',
    'file:///tmp/site',
    'data:text/plain,site',
  ])('rejects a non-web or malformed verified origin: %s', (origin) => {
    expect(getVerifiedOrigin(proposal('VALID', origin))).toBeNull();
  });
});

describe('buildUrl', () => {
  test('omits undefined/null query params (does not serialize to literal "undefined")', () => {
    const url = uriUtils.buildUrl({
      protocol: 'onekey-wallet',
      path: 'invited_by_friend',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      query: { code: 'abc', page: undefined } as any,
    });
    expect(url).toBe('onekey-wallet://invited_by_friend?code=abc');
  });

  test('builds the Infini subscription custom-scheme URL without query params', () => {
    expect(
      uriUtils.buildDeepLinkUrl({
        path: EOneKeyDeepLinkPath.prime_subscription,
      }),
    ).toBe('onekey-wallet://prime_subscription');
  });
});

describe('Punycode detection', () => {
  test('detects Punycode in URL', () => {
    const urlsWithPunycode = [
      'https://аррӏе.com',
      'https://新华网.cn',
      'https://中资源.com',
      'http://xn--s7y.co',
    ];
    expect(urlsWithPunycode.every((url) => containsPunycode(url))).toBeTruthy();
  });

  test('does not falsely detect Punycode in ASCII URL', () => {
    const asciiUrls = [
      'https://www.npmjs.com/package/punycode',
      'http://example.com',
      'https://github.com/mathiasbynens/punycode.js/pulls?q=is%3Apr+is%3Aclosed',
      'https://github.com/OneKeyHQ/app-monorepo/pulls?q=is%3Apr+is%3Aclosed',
      'https://github.com/OneKeyHQ/app-monorepo/pulls?q=is%3Apr+is%3Aclose',
    ];
    expect(asciiUrls.every((url) => containsPunycode(url))).toBeFalsy();
  });

  test('detects Punycode in URL with mixed characters', () => {
    const mixedUrls = ['http://xn--fiq228c.com', 'xn--maana-pta.com'];
    expect(mixedUrls.every((url) => containsPunycode(url))).toBeTruthy();
  });

  test('handles URLs without protocol', () => {
    const urlWithoutProtocol = 'xn--s7y.co';
    expect(containsPunycode(urlWithoutProtocol)).toBeTruthy();
  });

  test('returns false for malformed URL', () => {
    const malformedUrl = 'ht!tp://xn--s7y.co';
    expect(containsPunycode(malformedUrl)).toBeFalsy();
  });
});

describe('validateUrl', () => {
  test('returns original URL for complete URLs', () => {
    const completeUrls = [
      'https://google.com',
      'https://github.com/user/repo',
      'https://web3.okx.com/token/ethereum?cg=1&lmi=all&rb=6&vmi=all',
    ];
    completeUrls.forEach((url) => {
      expect(validateUrl(url)).toBe(url);
    });
  });

  test('adds https prefix for valid domain names', () => {
    const testCases = [
      { input: 'http://a.com', expected: 'https://a.com' },
      { input: 'https://a.com', expected: 'https://a.com' },
      { input: 'https://a.com/path', expected: 'https://a.com/path' },
      {
        input: 'https://a.com/path?query=value',
        expected: 'https://a.com/path?query=value',
      },
      {
        input: 'https://a.com/path?query=value#hash',
        expected: 'https://a.com/path?query=value#hash',
      },
      {
        input: 'https://a.com/path?query=value#hash',
        expected: 'https://a.com/path?query=value#hash',
      },
      { input: 'google.com', expected: 'https://google.com' },
      { input: 'baidu.cn', expected: 'https://baidu.cn' },
      { input: 'example.co.uk', expected: 'https://example.co.uk' },
      { input: 'sub.domain.org', expected: 'https://sub.domain.org' },
    ];
    testCases.forEach(({ input, expected }) => {
      expect(validateUrl(input)).toBe(expected);
    });
  });

  test('uses http for bare public IP addresses', () => {
    expect(validateUrl('6.6.6.6')).toBe('http://6.6.6.6');
    expect(validateUrl('6.6.6.6:8080/path')).toBe('http://6.6.6.6:8080/path');
    expect(validateUrl('6。6。6。6:8080')).toBe('http://6.6.6.6:8080');
    expect(validateUrl('http://6.6.6.6:8080/path')).toBe(
      'http://6.6.6.6:8080/path',
    );
    expect(validateUrl('https://6.6.6.6:8080/path')).toBe(
      'https://6.6.6.6:8080/path',
    );
    expect(validateUrl('[2606:4700:4700::1111]')).toBe(
      'http://[2606:4700:4700::1111]',
    );
  });

  test('returns Google search URL for invalid inputs', () => {
    const invalidInputs = [
      'search query',
      'how to code',
      'localhost',
      'just text',
      'test',
    ];
    invalidInputs.forEach((input) => {
      const result = validateUrl(input);
      expect(result).toBe(
        `https://www.google.com/search?q=${encodeURIComponent(input)}`,
      );
    });
  });

  test('allows HTTP localhost only when explicitly enabled', () => {
    const testCases = [
      {
        input: 'http://localhost:3000/path?query=value',
        expected: 'http://localhost:3000/path?query=value',
      },
      { input: 'http://127.0.0.1:5173/', expected: 'http://127.0.0.1:5173/' },
      { input: 'localhost', expected: 'http://localhost' },
      { input: 'localhost:3000', expected: 'http://localhost:3000' },
      { input: '127.0.0.1:5173', expected: 'http://127.0.0.1:5173' },
      { input: '127。0。0。1:8888', expected: 'http://127.0.0.1:8888' },
      { input: '[::1]:5173', expected: 'http://[::1]:5173' },
      { input: '10.0.0.1:3000', expected: 'http://10.0.0.1:3000' },
      { input: '192.168.0.1', expected: 'http://192.168.0.1' },
      {
        input: '169.254.169.254/latest/meta-data',
        expected: 'http://169.254.169.254/latest/meta-data',
      },
    ];
    testCases.forEach(({ input, expected }) => {
      expect(validateUrl(input)).not.toBe(expected);
      expect(validateUrl(input, { allowLocalhostUrl: true })).toBe(expected);
    });
  });

  test('normalizes only localhost and IP hostname separators', () => {
    expect(
      validateUrl('http://localhost/file。json?name=a．b#part｡1', {
        allowLocalhostUrl: true,
      }),
    ).toBe('http://localhost/file。json?name=a．b#part｡1');
    expect(
      validateUrl('http://127。0。0。1/file。json?name=a．b#part｡1', {
        allowLocalhostUrl: true,
      }),
    ).toBe('http://127.0.0.1/file。json?name=a．b#part｡1');
    expect(validateUrl('6。6。6。6/file。json?name=a．b#part｡1')).toBe(
      'http://6.6.6.6/file。json?name=a．b#part｡1',
    );
  });
});

describe('isWebSearchInput', () => {
  test('is true for input that validateUrl turns into a web search', () => {
    ['search query', 'how to code', 'test', 'localhost:3000'].forEach(
      (input) => {
        expect(isWebSearchInput(input)).toBe(true);
        expect(validateUrl(input)).toBe(buildGoogleSearchUrl(input));
      },
    );
  });

  test('is false for input that validateUrl opens as a URL', () => {
    [
      'google.com',
      'https://github.com/user/repo',
      'https://example.com/tx?hash=0xabc',
      '6.6.6.6:8080/path',
    ].forEach((input) => {
      expect(isWebSearchInput(input)).toBe(false);
      expect(validateUrl(input)).not.toBe(buildGoogleSearchUrl(input));
    });
  });

  test('follows the localhost option', () => {
    expect(isWebSearchInput('localhost:3000')).toBe(true);
    expect(
      isWebSearchInput('localhost:3000', { allowLocalhostUrl: true }),
    ).toBe(false);
  });
});

describe('parseDappRedirect', () => {
  test('allows localhost redirects only when explicitly enabled', () => {
    const localUrls = [
      'http://localhost:3000',
      'http://127.0.0.1:5173',
      'http://127.0.0.2:5173',
      'http://127。0。0。1:8888',
      'https://127.0.0.1:3000/',
      'https://127。0。0。1:3000/',
      'http://[::1]:5173',
      'http://10.0.0.1:3000',
      'http://172.16.0.1',
      'http://192.168.0.1',
      'http://169.254.169.254/latest/meta-data',
      'http://[fc00::1]:5173',
      'http://[fe80::1]:5173',
    ];
    localUrls.forEach((url) => {
      expect(uriUtils.parseDappRedirect(url, []).action).toBe(
        uriUtils.EDAppOpenActionEnum.DENY,
      );
      expect(
        uriUtils.parseDappRedirect(url, [], {
          allowLocalhostUrl: true,
        }).action,
      ).toBe(uriUtils.EDAppOpenActionEnum.ALLOW);
    });
  });

  test('does not bypass protocol checks for localhost redirects', () => {
    ['ftp://localhost', 'file://127.0.0.1'].forEach((url) => {
      expect(
        uriUtils.parseDappRedirect(url, [], {
          allowLocalhostUrl: true,
        }).action,
      ).toBe(uriUtils.EDAppOpenActionEnum.DENY);
    });
  });

  test('allows HTTP public IP redirects without allowing HTTP domains', () => {
    [
      'http://6.6.6.6',
      'http://6.6.6.6:8080/path',
      'http://[2606:4700:4700::1111]/',
    ].forEach((url) => {
      expect(uriUtils.parseDappRedirect(url, []).action).toBe(
        uriUtils.EDAppOpenActionEnum.ALLOW,
      );
    });
    expect(uriUtils.parseDappRedirect('http://example.com', []).action).toBe(
      uriUtils.EDAppOpenActionEnum.DENY,
    );
  });

  test('blocks private and reserved HTTP IP redirects without local URL access', () => {
    [
      'http://127.0.0.2',
      'http://10.0.0.1',
      'http://192.168.0.1',
      'http://169.254.169.254/latest/meta-data',
      'http://100.64.0.1',
      'http://192.0.2.1',
      'http://198.51.100.1',
      'http://203.0.113.1',
      'http://[::ffff:192.168.0.1]/',
      'http://[2001:db8::1]/',
    ].forEach((url) => {
      expect(uriUtils.parseDappRedirect(url, []).action).toBe(
        uriUtils.EDAppOpenActionEnum.DENY,
      );
    });
  });
});

describe('isLocalhostUrl', () => {
  test('matches localhost and 127.0.0.1 inputs with or without protocol', () => {
    [
      'localhost',
      'localhost:3000',
      'http://localhost:3000/path',
      '127.0.0.1',
      '127.0.0.1:5173',
      'http://127.0.0.1:5173/',
      '127。0。0。1',
      '127。0。0。1:8888',
      'http://127。0。0。1:8888/',
      '127．0．0．1:8888',
      '127｡0｡0｡1:8888',
      '[::1]:5173',
      'http://[::1]:5173/',
    ].forEach((url) => {
      expect(isLocalhostUrl(url)).toBe(true);
    });
  });

  test('rejects non-localhost hostnames', () => {
    [
      'localhost.com',
      'example.com',
      'http://example.com/localhost',
      'search query',
      'http://',
    ].forEach((url) => {
      expect(isLocalhostUrl(url)).toBe(false);
    });
  });
});

describe('isIpAddressUrl', () => {
  test('matches IP inputs with or without protocol', () => {
    [
      '6.6.6.6',
      '6.6.6.6:8080',
      'http://6.6.6.6:8080/path',
      'https://6.6.6.6/path',
      '10.0.0.1',
      '[2001:db8::1]:8080',
      'http://[2001:db8::1]:8080/path',
    ].forEach((url) => {
      expect(isIpAddressUrl(url)).toBe(true);
    });
  });

  test('rejects domain names and incomplete IP-like text', () => {
    ['qq.com', 'example.com', '5.5.5', 'search query'].forEach((url) => {
      expect(isIpAddressUrl(url)).toBe(false);
    });
  });
});

describe('isPublicIpAddressUrl', () => {
  test('matches only globally routable IP inputs', () => {
    [
      '6.6.6.6',
      'http://6.6.6.6:8080/path',
      '[2606:4700:4700::1111]:8080',
      'http://[2606:4700:4700::1111]/',
      'http://[::ffff:8.8.8.8]/',
    ].forEach((url) => {
      expect(isPublicIpAddressUrl(url)).toBe(true);
    });

    [
      '127.0.0.2',
      '10.0.0.1',
      '192.168.0.1',
      '169.254.169.254',
      '192.0.2.1',
      '203.0.113.1',
      '[::1]',
      '[fc00::1]',
      '[fe80::1]',
      '[2001:db8::1]',
      'http://[::ffff:192.168.0.1]/',
    ].forEach((url) => {
      expect(isPublicIpAddressUrl(url)).toBe(false);
    });
  });
});

describe('isLocalhostOrPrivateIpUrl', () => {
  test('matches localhost and non-public IP inputs', () => {
    [
      'localhost',
      '127.0.0.1',
      '127.0.0.2',
      '10.0.0.1',
      '192.168.0.1',
      '169.254.169.254',
      '[::1]',
      '[fc00::1]',
      '[fe80::1]',
      '[2001:db8::1]',
      'http://[::ffff:192.168.0.1]/',
    ].forEach((url) => {
      expect(isLocalhostOrPrivateIpUrl(url)).toBe(true);
    });

    ['onekey.so', '6.6.6.6', '[2606:4700:4700::1111]'].forEach((url) => {
      expect(isLocalhostOrPrivateIpUrl(url)).toBe(false);
    });
  });
});

describe('isUrlWithoutProtocol', () => {
  test('returns true for valid URLs without protocol', () => {
    const validUrls = [
      'onekey.so',
      'onekey.so/invite/ABC123',
      'www.google.com',
      'www.example.com/path/to/page',
      'sub.domain.example.com',
      'example.co.uk',
    ];
    validUrls.forEach((url) => {
      expect(isUrlWithoutProtocol(url)).toBe(true);
    });
  });

  test('returns false for URLs with protocol', () => {
    const urlsWithProtocol = [
      'https://onekey.so',
      'http://google.com',
      'https://www.example.com/path',
    ];
    urlsWithProtocol.forEach((url) => {
      expect(isUrlWithoutProtocol(url)).toBe(false);
    });
  });

  test('returns false for invalid inputs', () => {
    const invalidInputs = [
      'just text',
      'hello world',
      'ABC123',
      'localhost',
      '',
    ];
    invalidInputs.forEach((input) => {
      expect(isUrlWithoutProtocol(input)).toBe(false);
    });
  });
});

describe('ensureHttpsPrefix', () => {
  test('returns URL unchanged if already has https://', () => {
    const httpsUrls = [
      'https://onekey.so',
      'https://www.google.com/search',
      'https://example.com/path?query=value',
    ];
    httpsUrls.forEach((url) => {
      expect(ensureHttpsPrefix(url)).toBe(url);
    });
  });

  test('returns URL unchanged if already has http://', () => {
    const httpUrls = ['http://onekey.so', 'http://www.google.com'];
    httpUrls.forEach((url) => {
      expect(ensureHttpsPrefix(url)).toBe(url);
    });
  });

  test('adds https:// prefix to valid URLs without protocol', () => {
    const testCases = [
      { input: 'onekey.so', expected: 'https://onekey.so' },
      {
        input: 'onekey.so/invite/ABC123',
        expected: 'https://onekey.so/invite/ABC123',
      },
      { input: 'www.google.com', expected: 'https://www.google.com' },
      { input: 'example.co.uk/path', expected: 'https://example.co.uk/path' },
    ];
    testCases.forEach(({ input, expected }) => {
      expect(ensureHttpsPrefix(input)).toBe(expected);
    });
  });

  test('returns input unchanged for non-URL text', () => {
    const nonUrls = ['ABC123', 'just text', 'hello world', 'localhost'];
    nonUrls.forEach((input) => {
      expect(ensureHttpsPrefix(input)).toBe(input);
    });
  });

  test('returns empty string for empty input', () => {
    expect(ensureHttpsPrefix('')).toBe('');
  });
});

describe('ensureHttpPrefix', () => {
  test('returns URL unchanged if it already has a protocol', () => {
    expect(ensureHttpPrefix('http://localhost:3000')).toBe(
      'http://localhost:3000',
    );
    expect(ensureHttpPrefix('https://example.com')).toBe('https://example.com');
    expect(ensureHttpPrefix('onekey-wallet:account/list')).toBe(
      'onekey-wallet:account/list',
    );
    expect(ensureHttpPrefix('mailto:test@example.com')).toBe(
      'mailto:test@example.com',
    );
  });

  test('adds http:// prefix to URL-like text without protocol', () => {
    expect(ensureHttpPrefix('localhost:3000')).toBe('http://localhost:3000');
    expect(ensureHttpPrefix('6.6.6.6:8080')).toBe('http://6.6.6.6:8080');
    expect(ensureHttpPrefix('6。6。6。6:8080')).toBe('http://6.6.6.6:8080');
  });

  test('normalizes only localhost and IP host separators', () => {
    expect(ensureHttpPrefix('http://localhost/file。json?name=a．b')).toBe(
      'http://localhost/file。json?name=a．b',
    );
    expect(ensureHttpPrefix('http://127。0。0。1/file。json?name=a．b')).toBe(
      'http://127.0.0.1/file。json?name=a．b',
    );
    expect(ensureHttpPrefix('http://6。6。6。6/file。json?name=a．b')).toBe(
      'http://6.6.6.6/file。json?name=a．b',
    );
  });
});

describe('buildGoogleSearchUrl', () => {
  test('builds an explicit Google search URL for localhost keywords', () => {
    expect(buildGoogleSearchUrl('http://localhost:3000')).toBe(
      'https://www.google.com/search?q=http%3A%2F%2Flocalhost%3A3000',
    );
  });
});

describe('parseUrl', () => {
  test('parses standard https URLs correctly', () => {
    const result = parseUrl('https://example.com/path?q=1');
    expect(result).toMatchObject({
      hostname: 'example.com',
      pathname: '/path',
      urlSchema: 'https',
    });
  });

  test('normalizes custom scheme URLs where hostname is empty', () => {
    // Hermes URL parser returns hostname='' and pathname='//host/path'
    // for custom schemes; this tests the normalization logic
    const result = parseUrl('onekey-wallet://account/list');
    expect(result).toMatchObject({
      hostname: 'account',
      pathname: '/list',
      urlSchema: 'onekey-wallet',
    });
  });

  test('normalizes custom scheme URLs with no path', () => {
    const result = parseUrl('onekey-wallet://account');
    expect(result).toMatchObject({
      hostname: 'account',
      urlSchema: 'onekey-wallet',
    });
    // V8 returns pathname='' for custom schemes without a path,
    // Hermes normalization produces pathname='/' via the fallback branch.
    // Accept either to keep the test cross-engine compatible.
    expect(['', '/']).toContain(result?.pathname);
  });

  test('normalizes origin to null for non-http schemes', () => {
    const result = parseUrl('onekey-wallet://account/list');
    expect(result?.origin).toBe('null');
  });

  test('preserves origin for http/https schemes', () => {
    const result = parseUrl('https://example.com/path');
    expect(result?.origin).toBe('https://example.com');
  });

  test('builds urlPathList correctly for custom schemes', () => {
    const result = parseUrl('onekey-wallet://account/list');
    expect(result?.urlPathList).toEqual(['account', 'list']);
  });

  test('returns null for invalid URLs', () => {
    expect(parseUrl('not a url')).toBeNull();
  });
});

describe('validateUrl trailing slash handling', () => {
  test('strips root-only trailing slash', () => {
    // Root-only path: https://google.com/ -> https://google.com
    expect(validateUrl('https://google.com/')).toBe('https://google.com');
  });

  test('trailing slash on deeper paths depends on platform', () => {
    // On native (Hermes), trailing slashes are stripped (Hermes URL parser quirk).
    // On Node/web, trailing slashes are preserved (semantically meaningful).
    const expected = platformEnv.isNative
      ? 'https://example.com/path'
      : 'https://example.com/path/';
    expect(validateUrl('https://example.com/path/')).toBe(expected);
  });

  test('preserves paths without trailing slash', () => {
    expect(validateUrl('https://example.com/path')).toBe(
      'https://example.com/path',
    );
  });

  test('query params and hash after normalization', () => {
    const expected = platformEnv.isNative
      ? 'https://example.com/path?q=1#hash'
      : 'https://example.com/path/?q=1#hash';
    expect(validateUrl('https://example.com/path/?q=1#hash')).toBe(expected);
  });
});

describe('validateUrl long URLs', () => {
  test('keeps a Google search URL for a long non-ASCII query', () => {
    const searchUrl = buildGoogleSearchUrl('比'.repeat(300));
    expect(searchUrl.length).toBeGreaterThan(2084);
    expect(validateUrl(searchUrl)).toBe(searchUrl);
  });

  test('opens a long https URL instead of searching for it', () => {
    const longUrl = `https://example.com/search?${'a=1&'.repeat(600)}`;
    expect(longUrl.length).toBeGreaterThan(2084);
    expect(validateUrl(longUrl)).toBe(longUrl);
  });

  test('still searches long text that is not a URL', () => {
    const text = '比'.repeat(300);
    expect(validateUrl(text)).toBe(buildGoogleSearchUrl(text));
  });
});

describe('containsPunycode', () => {
  test('detects unicode hostnames (Hermes keeps unicode, V8 normalizes to xn--)', () => {
    // xn-- prefixed domains
    expect(containsPunycode('http://xn--fiq228c.com')).toBe(true);
    // Unicode domains
    expect(containsPunycode('https://аррӏе.com')).toBe(true);
    expect(containsPunycode('https://新华网.cn')).toBe(true);
  });

  test('returns false for plain ASCII domains', () => {
    expect(containsPunycode('https://google.com')).toBe(false);
    expect(containsPunycode('https://example.co.uk')).toBe(false);
  });
});

describe('sanitizeWebsiteEntryForTelemetry', () => {
  const WEB_SEARCH = {
    dappDomain: 'www.google.com/search',
    dappName: 'www.google.com/search',
  };

  test.each([
    // Universal search's web search row: the typed text is the URL.
    ['abandon ability able about above absent', 'Google'],
    // The address bar: the typed text is both the URL and the title. A
    // private-key-shaped input, the public secp256k1 test value 1.
    [
      '0000000000000000000000000000000000000000000000000000000000000001',
      '0000000000000000000000000000000000000000000000000000000000000001',
    ],
    // The Discovery search action: a search URL titled with the query.
    [buildGoogleSearchUrl('my seed words'), 'my seed words'],
    // A results page reopened from history, with `q` after other parameters.
    [
      'https://www.google.com/search?client=safari&q=abandon+ability',
      'abandon ability - Google Search',
    ],
  ])('keeps the search text of %p out', (url, title) => {
    expect(uriUtils.sanitizeWebsiteEntryForTelemetry({ url, title })).toEqual(
      WEB_SEARCH,
    );
  });

  test('keeps the domain and title of a site or dApp', () => {
    expect(
      uriUtils.sanitizeWebsiteEntryForTelemetry({
        url: 'https://app.uniswap.org/#/swap?token=secret',
        title: 'Uniswap',
      }),
    ).toEqual({ dappDomain: 'app.uniswap.org', dappName: 'Uniswap' });
    expect(
      uriUtils.sanitizeWebsiteEntryForTelemetry({
        url: 'app.uniswap.org/pools?code=xyz',
        title: 'app.uniswap.org/pools?code=xyz',
      }),
    ).toEqual({
      dappDomain: 'app.uniswap.org/pools',
      dappName: 'app.uniswap.org/pools',
    });
    expect(
      uriUtils.sanitizeWebsiteEntryForTelemetry({
        url: 'http://localhost:3000/app?session=1',
        title: 'Local dApp',
      }),
    ).toEqual({ dappDomain: 'localhost:3000/app', dappName: 'Local dApp' });
  });
});

describe('stripWebSearchQuery', () => {
  test.each([
    [
      'https://www.google.com/search?q=abandon+ability',
      'https://www.google.com/search',
    ],
    [
      'https://www.google.com/search?client=safari&q=abandon+ability',
      'https://www.google.com/search',
    ],
    // Google repeats the typed text in `oq`, and a fragment can hold it too.
    [
      'https://google.com/search?q=abandon+ability&oq=abandon+abil#q=abandon',
      'https://google.com/search',
    ],
  ])('drops the query and fragment of the results URL %p', (url, stripped) => {
    expect(uriUtils.stripWebSearchQuery(url)).toBe(stripped);
  });

  test.each([
    'https://app.uniswap.org/swap?chain=mainnet#/tokens',
    'https://www.google.com/',
    'https://www.google.com/search',
    'https://www.google.com/maps?q=berlin',
    'https://example.org/search?q=abandon+ability',
    'abandon ability',
    '',
  ])('returns %p unchanged', (url) => {
    expect(uriUtils.stripWebSearchQuery(url)).toBe(url);
  });
});

describe('sanitizeUrlForTelemetry & sanitizeTextForTelemetry', () => {
  test('strips credentials, query strings, and hash fragments while keeping domain and subpath', () => {
    expect(
      uriUtils.sanitizeUrlForTelemetry(
        'https://user:pass@app.uniswap.org:8443/swap/eth?token=secret&session=1#access_token=abc',
      ),
    ).toBe('app.uniswap.org:8443/swap/eth');
    expect(uriUtils.sanitizeUrlForTelemetry('https://onekey.so/?ref=123')).toBe(
      'onekey.so',
    );
    expect(
      uriUtils.sanitizeUrlForTelemetry('app.uniswap.org/pools?code=xyz#frag'),
    ).toBe('app.uniswap.org/pools');
    expect(
      uriUtils.sanitizeUrlForTelemetry('data:text/html;base64,c2VjcmV0'),
    ).toBe('data:');
    expect(
      uriUtils.sanitizeUrlForTelemetry(
        'data:text/plain,foo@example.com/secret',
      ),
    ).toBe('data:');
    expect(
      uriUtils.sanitizeUrlForTelemetry('DATA:foo@example.com/secret'),
    ).toBe('data:');
    expect(
      uriUtils.sanitizeUrlForTelemetry(
        'mailto:user@example.com?subject=secret',
      ),
    ).toBe('mailto:');
    expect(
      uriUtils.sanitizeUrlForTelemetry(['javascript', ':alert(1)'].join('')),
    ).toBe(['javascript', ':'].join(''));
  });

  test('sanitizes URL-shaped titles while preserving plain dApp names', () => {
    expect(uriUtils.sanitizeTextForTelemetry('Uniswap Interface')).toBe(
      'Uniswap Interface',
    );
    expect(
      uriUtils.sanitizeTextForTelemetry(
        'https://app.example.com/auth/callback?token=secret#session=1',
      ),
    ).toBe('app.example.com/auth/callback');
    expect(
      uriUtils.sanitizeTextForTelemetry('app.example.com/login?session=secret'),
    ).toBe('app.example.com/login');
    expect(uriUtils.sanitizeTextForTelemetry('example.com?token=secret')).toBe(
      'example.com',
    );
    expect(uriUtils.sanitizeTextForTelemetry('example.com#session=1')).toBe(
      'example.com',
    );
    expect(
      uriUtils.sanitizeTextForTelemetry(
        'user:pass@app.example.com:8443?token=secret',
      ),
    ).toBe('app.example.com:8443');
    expect(
      uriUtils.sanitizeTextForTelemetry(
        'localhost:3000?token=secret',
        'localhost:3000?token=secret',
      ),
    ).toBe('localhost:3000');
  });
});

describe('sanitizeUrlForRequestLog', () => {
  const PLACEHOLDER = '<redacted-url>';

  test.each([
    // Scheme, host and port.
    ['https://rpc.example.com', 'https://rpc.example.com'],
    ['https://rpc.example.com/', 'https://rpc.example.com'],
    ['https://rpc.example.com/v2/key-in-the-path', 'https://rpc.example.com'],
    ['https://rpc.example.com/v1?key=k#f', 'https://rpc.example.com'],
    ['https://user:pass@rpc.example.com/v1', 'https://rpc.example.com'],
    ['https://user@rpc.example.com/v1', 'https://rpc.example.com'],
    ['https://:pass@rpc.example.com/v1', 'https://rpc.example.com'],
    ['http://user:pass@127.0.0.1:8545/v1?k=1#f', 'http://127.0.0.1:8545'],
    ['https://user:pass@[::1]:8545/v1', 'https://[::1]:8545'],
    ['https://user:p%40ss@rpc.example.com/v1', 'https://rpc.example.com'],
    ['HTTPS://User:Pass@RPC.Example.com:443/V1', 'https://rpc.example.com'],
    ['ws://user:pass@127.0.0.1:8546/v1', 'ws://127.0.0.1:8546'],
    ['wss://user:pass@rpc.example.com:443/v1?k=1', 'wss://rpc.example.com'],
    // Spellings the URL parser reads as the same kind of URL.
    ['  https://user:pass@rpc.example.com/v1  ', 'https://rpc.example.com'],
    ['https:/user:pass@rpc.example.com/v1', 'https://rpc.example.com'],
    ['https:user:pass@rpc.example.com/v1', 'https://rpc.example.com'],
    ['https:\\\\user:pass@rpc.example.com\\v1', 'https://rpc.example.com'],
    ['ht\ttps://user:pass@rpc.example.com/v1', 'https://rpc.example.com'],
    // The OneKey API: the first three parts of the path as well.
    [
      'https://wallet.onekeycn.com/wallet/v1/account/get-account?address=a#f',
      'https://wallet.onekeycn.com/wallet/v1/account',
    ],
    [
      'https://user:pass@prime.onekeytest.com:8443/prime/v1/user/device/id',
      'https://prime.onekeytest.com:8443/prime/v1/user',
    ],
    [
      'https://wallet.onekeycn.com//wallet//v1/account/get-account',
      'https://wallet.onekeycn.com/wallet/v1/account',
    ],
    ['https://swap.onekeycn.com/swap/v1', 'https://swap.onekeycn.com/swap/v1'],
    ['https://swap.onekeycn.com/', 'https://swap.onekeycn.com'],
    ['https://swap.onekeycn.com?a=1', 'https://swap.onekeycn.com'],
    // By position, whatever the parts look like.
    [
      'https://swap.onekeycn.com/0x01/v1/%20/abc',
      'https://swap.onekeycn.com/0x01/v1/%20',
    ],
    // Pages on the domains of the API, and hosts that only look like the API.
    ['https://app.onekeytest.com/btc/address', 'https://app.onekeytest.com'],
    ['https://tx.onekeytest.com/btc/address/a', 'https://tx.onekeytest.com'],
    ['https://onekeycn.com/wallet/v1/account', 'https://onekeycn.com'],
    ['https://wallet.onekey.so/wallet/v1/a', 'https://wallet.onekey.so'],
    ['https://walletonekeycn.com/wallet/v1', 'https://walletonekeycn.com'],
    [
      'https://wallet.onekeycn.com.example.com/wallet/v1',
      'https://wallet.onekeycn.com.example.com',
    ],
    // Without a host: nothing of the text.
    ['/wallet/v1/account?address=a#f', PLACEHOLDER],
    ['/', PLACEHOLDER],
    ['', PLACEHOLDER],
    ['?address=a', PLACEHOLDER],
    ['#f', PLACEHOLDER],
    ['https://user:pass@[rpc.example.com/v1', PLACEHOLDER],
    ['https://user:pa/ss@rpc.example.com/v1', PLACEHOLDER],
    ['//user:pass@rpc.example.com/v1', PLACEHOLDER],
    ['/\\user:pass@rpc.example.com/v1', PLACEHOLDER],
    ['\\\\user:pass@rpc.example.com/v1', PLACEHOLDER],
    ['/\t/user:pass@rpc.example.com/v1', PLACEHOLDER],
    ['user:pass@rpc.example.com/v1', PLACEHOLDER],
    ['user@rpc.example.com/v1', PLACEHOLDER],
    ['rpc.example.com/v1', PLACEHOLDER],
    ['localhost:8545/v1?k=1', PLACEHOLDER],
    // Another scheme: nothing of the text.
    ['ftp://user:pass@rpc.example.com/v1', PLACEHOLDER],
    ['app:///index.html#/market', PLACEHOLDER],
    ['mailto:user@rpc.example.com', PLACEHOLDER],
    // A local resource: its scheme.
    ['data:text/plain,user:pass@rpc.example.com/v1', 'data:'],
    ['DATA:text/plain;base64,c2VjcmV0', 'data:'],
    ['blob:https://user:pass@rpc.example.com/0000-0000', 'blob:'],
    ['file:///Users/name/Documents/backup.json', 'file:'],
    ['chrome-extension://extension-id/static/a.wasm?v=1', 'chrome-extension:'],
    ['moz-extension://extension-id/static/a.wasm', 'moz-extension:'],
  ])('logs %j as %j', (url, logged) => {
    expect(uriUtils.sanitizeUrlForRequestLog(url)).toBe(logged);
  });

  // A service added to the app is an API host without a change here.
  test.each(
    Object.values(endpointsMap).flatMap((endpoints) =>
      Object.values(endpoints),
    ),
  )('keeps three path parts on the endpoint %s', (endpoint) => {
    expect(
      uriUtils.sanitizeUrlForRequestLog(
        `${endpoint}/service/v1/resource/value/more?query=1#fragment`,
      ),
    ).toBe(`${endpoint}/service/v1/resource`);
  });
});

describe('addressIsEnsFormat', () => {
  it.each(['vitalik.eth', 'pay.vitalik.eth', '元宇宙.bnb', 'vitalik.x'])(
    'reads %s as a name',
    (text) => {
      expect(addressIsEnsFormat(text)).toBe(true);
    },
  );

  it.each([
    'vitalik',
    '.eth',
    'vitalik..eth',
    ' vitalik.eth',
    'vitalik. eth',
    'my vitalik.eth',
    'vitalik.eth vitalik.eth',
    'vitalik.eth\tpay',
    'my\u00a0vitalik.eth',
  ])('does not read %j as a name', (text) => {
    expect(addressIsEnsFormat(text)).toBe(false);
  });
});
