import { INVOICE } from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';

import { NetworkScene } from './network';

// The start, the end and the error line of one request.
function linesOf(path: string, label?: string) {
  const scene = new NetworkScene();
  const request = {
    requestType: 'axios',
    method: 'get',
    path,
    label,
    requestId: 'req-123',
  };
  return [
    scene.start('axios', 'get', path, 'req-123', label),
    scene.end({ ...request, statusCode: 200, responseCode: 0 }),
    scene.error({
      ...request,
      statusCode: 400,
      responseCode: 100,
      errorMessage: 'TypeError',
    }),
  ].flat();
}

describe('NetworkScene lines of a request', () => {
  it.each([
    [
      'the first three path parts on the OneKey API',
      'https://prime.onekeycn.com/prime/v1/user/device/device-1?a=1#f',
      'https://prime.onekeycn.com/prime/v1/user',
    ],
    [
      'the host alone elsewhere',
      'https://user:pass@rpc.example.com:8545/v2/key-1?a=1#f',
      'https://rpc.example.com:8545',
    ],
    ['no part of a relative path', '/v2/key-1?a=1#f', '<redacted-url>'],
    // The two checks do not look at the query or the fragment.
    [
      'the request ID when the query names the decode route',
      'https://wallet.onekeycn.com/wallet/v1/network/list?a=/invoices/decode/b',
      'https://wallet.onekeycn.com/wallet/v1/network',
    ],
    [
      'their own route when the fragment names a restricted one',
      'https://wallet.onekeycn.com/wallet/v1/network/list#/wallet/v1/account/token/search',
      'https://wallet.onekeycn.com/wallet/v1/network',
    ],
  ])('hold %s', (_, path, target) => {
    expect(linesOf(path)).toEqual([
      `axios:get:${target}, requestId: req-123`,
      `axios:get:${target}:200, requestId: req-123, responseCode: 0, errorMessage: `,
      `axios:get:${target}:400, requestId: req-123, responseCode: 100, errorMessage: TypeError`,
    ]);
  });

  it('hold a label as it is, in place of the URL', () => {
    expect(linesOf('', 'Sui custom RPC')).toEqual([
      'axios:get:Sui custom RPC, requestId: req-123',
      'axios:get:Sui custom RPC:200, requestId: req-123, responseCode: 0, errorMessage: ',
      'axios:get:Sui custom RPC:400, requestId: req-123, responseCode: 100, errorMessage: TypeError',
    ]);
  });

  // The fixed route is longer than what is left of a URL, and it needs the
  // whole path: the check runs before the URL is cut.
  it.each([
    '/wallet/v1/account/token/search?a=1',
    '/wallet\\v1/./account/token/search',
  ])(
    'hold the fixed route of a request whose log is restricted, given as %j',
    (path) => {
      const route = '/wallet/v1/account/token/search';
      expect(linesOf(`https://wallet.onekeycn.com${path}`)).toEqual([
        `axios:get:${route}, requestId: req-123`,
        `axios:get:${route}:200, requestId: req-123, responseCode: 0, errorMessage: `,
        `axios:get:${route}:400, requestId: req-123, responseCode: 100, errorMessage: `,
      ]);
    },
  );
});

describe.each([
  [
    'https://lightning.onekeycn.com/lightning/v1',
    'https://lightning.onekeycn.com/lightning/v1/invoices',
  ],
  // Among the parts that stay.
  [
    'https://lightning.onekeycn.com',
    'https://lightning.onekeycn.com/invoices/decode',
  ],
  ['https://user:pass@api.example/lightning/v1', 'https://api.example'],
])('NetworkScene Lightning decode log redaction at %s', (base, target) => {
  it.each([
    ['as the app writes it', '/invoices/decode/:invoice?foo=bar'],
    ['with a part after the invoice', '/invoices/decode/:invoice/value'],
    ['in mixed case', '/Invoices/DECODE/:invoice'],
    // The URL parser reads `\` as `/`.
    ['with a backslash between the words', '/invoices\\decode/:invoice'],
    ['with backslashes alone', '\\invoices\\decode\\:invoice\\value'],
    ['with encoded backslashes', '/invoices%5Cdecode%5c:invoice'],
    ['with encoded slashes', '/invoices%2Fdecode%2f:invoice'],
    ['with doubled slashes', '//invoices//decode//:invoice'],
    ['with a line break', '/invoices/\ndecode/:invoice'],
    ['with `.` parts', '/./invoices/./decode/./:invoice'],
    ['with `..` parts', '/a/../invoices/a/../decode/a/../:invoice'],
    // Text in the place of the invoice that leaves the route once it is parsed.
    ['before `../`', '/invoices/decode/../../../../:invoice'],
    ['before `..\\`', '/invoices/decode/..\\..\\..\\..\\:invoice'],
  ])('emits only the target and the status for the route %s', (_, path) => {
    expect(linesOf(`${base}${path.replace(':invoice', INVOICE)}`)).toEqual([
      `axios:get:${target}`,
      `axios:get:${target}:200`,
      `axios:get:${target}:400`,
    ]);
  });
});
