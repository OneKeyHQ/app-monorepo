import { OneKeyLocalError } from '../../errors';

import { keepBreadcrumbAddressOriginAndPath } from './breadcrumbAddress';

// The first Ethereum transaction: public.
const HASH =
  '0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060';
const cut = (value: unknown) =>
  keepBreadcrumbAddressOriginAndPath({ data: { value } }).data?.value;

describe('keepBreadcrumbAddressOriginAndPath', () => {
  it.each([
    [
      `https://www.google.com/search?q=${HASH}#${HASH}`,
      'https://www.google.com/search',
    ],
    // As the page address arrives here: decoded, with the spaces of a query.
    [
      'https://www.google.com/search?q=two words&hl=en',
      'https://www.google.com/search',
    ],
    [
      `https://name:${HASH}@example.com:8443/a/b`,
      'https://example.com:8443/a/b',
    ],
    [`blob:https://example.com/${HASH}`, 'blob:'],
    [`data:text/html,<p>${HASH} two words</p>`, 'data:'],
    [`mailto:name@example.com?subject=${HASH}`, 'mailto:'],
    [`file:///Users/name/${HASH}.html`, 'file:'],
  ])('keeps the scheme, host and path of %s', (address, kept) => {
    expect(cut(address)).toBe(kept);
  });

  it('drops the page title and the fields that hold a query or a fragment', () => {
    const breadcrumb = keepBreadcrumbAddressOriginAndPath({
      category: 'electron',
      message: 'renderer.dom-ready',
      data: {
        id: 2,
        url: `https://www.google.com/search?q=${HASH}`,
        title: `${HASH} - Google Search`,
        'http.query': `?q=${HASH}`,
        'http.fragment': `#${HASH}`,
      },
    });
    expect(breadcrumb).toEqual({
      category: 'electron',
      message: 'renderer.dom-ready',
      data: { id: 2, url: 'https://www.google.com/search' },
    });
  });

  it('cuts an address inside a message and inside nested data', () => {
    const address = `https://www.google.com/search?q=${HASH} two words`;
    const breadcrumb = keepBreadcrumbAddressOriginAndPath({
      category: 'console',
      message: `load ${address}\nnext line`,
      data: {
        arguments: ['load', { address }, new Error(address), new URL(address)],
        logger: 'console',
      },
    });
    expect(JSON.stringify(breadcrumb)).not.toContain(HASH.slice(2));
    expect(JSON.stringify(breadcrumb)).not.toContain('two words');
    expect(breadcrumb.message).toBe(
      'load https://www.google.com/search\nnext line',
    );
    expect(breadcrumb.data.logger).toBe('console');
  });

  it('takes an object without a prototype and one that has no text', () => {
    const query = Object.assign(Object.create(null) as { url?: string }, {
      url: `https://example.com/a?q=${HASH}`,
    });
    class NoText {
      toString(): string {
        throw new OneKeyLocalError('no text');
      }
    }
    expect(cut([query, new NoText()])).toEqual([
      { url: 'https://example.com/a' },
      undefined,
    ]);
  });

  it('cuts an address in a long text in a short time', () => {
    const long = 'a'.repeat(200_000);
    const start = performance.now();
    expect(cut(`${long} ${long}://example.com/a?q=${HASH}`)).toBe(
      `${long} ${long}://example.com/a`,
    );
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('leaves text without an address as it is', () => {
    const breadcrumb = {
      category: 'child-process',
      message: 'Error: abnormal-exit at 10:53:02',
      data: {
        name: 'renderer.dom-ready',
        path: 'C:\\Program Files\\OneKey\\resources\\app.asar',
        exitCode: 1,
        ok: true,
        none: null,
      },
    };
    expect(keepBreadcrumbAddressOriginAndPath(breadcrumb)).toEqual(breadcrumb);
    const bare: { category: string; message?: string } = { category: 'app' };
    expect(keepBreadcrumbAddressOriginAndPath(bare)).toEqual(bare);
  });
});
