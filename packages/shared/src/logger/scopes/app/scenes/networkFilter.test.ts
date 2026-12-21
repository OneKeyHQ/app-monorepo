import { getRestrictedNetworkLogRoute } from './networkFilter';

const TOKEN_DETAIL = '/swap/v1/token/detail';
const TOKEN_SEARCH = '/wallet/v1/account/token/search';

describe('getRestrictedNetworkLogRoute', () => {
  it.each([
    [TOKEN_DETAIL, TOKEN_DETAIL],
    [
      `https://swap.onekey.test${TOKEN_DETAIL}?contractAddress=0x1`,
      TOKEN_DETAIL,
    ],
    [TOKEN_SEARCH, TOKEN_SEARCH],
    [`https://wallet.onekey.test${TOKEN_SEARCH}`, TOKEN_SEARCH],
    [`https://wallet.onekey.test${TOKEN_SEARCH}?a=1`, TOKEN_SEARCH],
    [`https://wallet.onekey.test${TOKEN_SEARCH}#a`, TOKEN_SEARCH],
    [`https://wallet.onekey.test${TOKEN_SEARCH}/`, TOKEN_SEARCH],
  ])('gives the fixed route of %s', (path, route) => {
    expect(getRestrictedNetworkLogRoute(path)).toBe(route);
  });

  it.each([
    '',
    '/swap/v1/networks',
    `${TOKEN_SEARCH}-batch`,
    `https://wallet.onekey.test${TOKEN_SEARCH}-batch`,
    `${TOKEN_SEARCH}es`,
  ])('restricts nothing for %p', (path) => {
    expect(getRestrictedNetworkLogRoute(path)).toBeUndefined();
  });

  it('restricts the batch address check, which can carry 32-byte hex', () => {
    const route = '/wallet/v1/account/validate-address-batch';
    expect(getRestrictedNetworkLogRoute(`https://a.test${route}`)).toBe(route);
    expect(getRestrictedNetworkLogRoute(route.slice(0, -6))).toBeUndefined();
  });

  it('restricts nothing without a path', () => {
    expect(getRestrictedNetworkLogRoute()).toBeUndefined();
  });
});
