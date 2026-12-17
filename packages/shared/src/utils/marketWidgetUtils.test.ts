import {
  buildMarketWidgetAssets,
  createMarketWidgetConfigurationSync,
  createMarketWidgetConfigurationWriter,
  parseMarketWidgetLinkUrl,
  shouldShowMarketWidgetBindingHint,
} from './marketWidgetUtils';

import type { IMarketWidgetConfiguration } from '../modules/MarketWidget/types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const configuration = (locale: string): IMarketWidgetConfiguration => ({
  schemaVersion: 1,
  assets: [],
  greenUp: true,
  locale,
});

describe('market widget configuration', () => {
  it('keeps mixed stock and token order and chain identity, excluding perps', () => {
    expect(
      buildMarketWidgetAssets([
        { assetId: 'bitcoin', chainId: '', contractAddress: '' },
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { perpsCoin: 'BTC', chainId: '', contractAddress: '' },
        {
          chainId: 'sol--101',
          contractAddress: 'MiXeDBase58',
          isNative: false,
        },
        { chainId: 'evm--1', contractAddress: '', isNative: true },
        { assetId: 'bitcoin', chainId: '', contractAddress: '' },
      ]),
    ).toEqual([
      { kind: 'asset', assetId: 'bitcoin', symbol: '', name: '' },
      { kind: 'stock', stockId: 'AAPL', symbol: 'AAPL', name: '' },
      {
        kind: 'token',
        chainId: 'sol--101',
        contractAddress: 'MiXeDBase58',
        requestTokenAddress: 'MiXeDBase58',
        isNative: false,
        symbol: '',
        name: '',
      },
      {
        kind: 'token',
        chainId: 'evm--1',
        contractAddress: '',
        requestTokenAddress: '',
        isNative: true,
        symbol: '',
        name: '',
      },
    ]);
  });

  it('deduplicates stock symbols without confusing them with chain tokens or contracts', () => {
    expect(
      buildMarketWidgetAssets([
        { stockId: 'nvda', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
        { stockId: '../NVDA', chainId: '', contractAddress: '' },
        {
          stockId: 'NVDA',
          perpsCoin: 'NVDA',
          chainId: '',
          contractAddress: '',
        },
        { stockId: 'NVDA', chainId: 'sol--101', contractAddress: 'NVDAtoken' },
      ]),
    ).toEqual([
      { kind: 'stock', stockId: 'NVDA', symbol: 'NVDA', name: '' },
      {
        kind: 'token',
        chainId: 'sol--101',
        contractAddress: 'NVDAtoken',
        requestTokenAddress: 'NVDAtoken',
        isNative: false,
        symbol: '',
        name: '',
      },
    ]);
  });

  it('does not send stock identities to older native binaries', () => {
    expect(
      buildMarketWidgetAssets(
        [
          { stockId: 'NVDA', chainId: '', contractAddress: '' },
          { assetId: 'btc', chainId: '', contractAddress: '' },
        ],
        { includeStocks: false },
      ),
    ).toEqual([{ kind: 'asset', assetId: 'btc', symbol: '', name: '' }]);
  });

  it('parses stock links and rejects mixed identities or path injection', () => {
    expect(
      parseMarketWidgetLinkUrl('onekey-wallet://market_widget?stockId=nvda')
        .target,
    ).toEqual({ kind: 'stock', stockId: 'NVDA' });
    for (const query of [
      'stockId=NVDA&assetId=btc',
      'stockId=..%2FNVDA',
      'stockId=NVDA&perpsCoin=NVDA',
    ]) {
      expect(
        parseMarketWidgetLinkUrl(`onekey-wallet://market_widget?${query}`)
          .target,
      ).toBeUndefined();
    }
  });

  it('bounds the exported public metadata and strips additional fields', () => {
    const input = Array.from({ length: 25 }, (_, index) => ({
      assetId: `asset-${index}`,
      chainId: '',
      contractAddress: '',
      accountId: 'private-account',
      balance: '123',
    }));
    const result = buildMarketWidgetAssets(input);
    expect(result).toHaveLength(20);
    expect(
      buildMarketWidgetAssets(input, {
        maxAssets: Number.POSITIVE_INFINITY,
      }).at(-1),
    ).toMatchObject({ assetId: 'asset-24' });
    expect(result[19]).toEqual({
      kind: 'asset',
      assetId: 'asset-19',
      symbol: '',
      name: '',
    });
    expect(JSON.stringify(result)).not.toContain('private-account');
    expect(buildMarketWidgetAssets([])).toEqual([]);
  });

  it('discards an obsolete background read before calling the native bridge', async () => {
    const old = deferred<IMarketWidgetConfiguration>();
    const write = jest.fn(async () => undefined);
    const sync = createMarketWidgetConfigurationSync({
      write,
      onError: jest.fn(),
    });
    const running = sync.request(() => old.promise);
    void sync.request(async () => configuration('zh-CN'));
    old.resolve(configuration('en-US'));
    await running;
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(configuration('zh-CN'));
  });

  it('serializes native writes while accepting a newer configuration', async () => {
    const oldWrite = deferred<void>();
    const write = jest.fn(async (value: IMarketWidgetConfiguration) => {
      if (value.locale === 'en-US') await oldWrite.promise;
    });
    const sync = createMarketWidgetConfigurationSync({
      write,
      onError: jest.fn(),
    });
    const running = sync.request(async () => configuration('en-US'));
    await Promise.resolve();
    void sync.request(async () => configuration('zh-CN'));
    await Promise.resolve();
    expect(write).toHaveBeenCalledTimes(1);
    oldWrite.resolve();
    await running;
    expect(write.mock.calls.map(([value]) => value.locale)).toEqual([
      'en-US',
      'zh-CN',
    ]);
    await sync.request(async () => configuration('ja-JP'));
    expect(write).toHaveBeenLastCalledWith(configuration('ja-JP'));
  });

  it('cancels an unmounted read and recovers after a native write failure', async () => {
    const old = deferred<IMarketWidgetConfiguration>();
    const write = jest
      .fn()
      .mockRejectedValueOnce(new Error('disk'))
      .mockResolvedValue(undefined);
    const onError = jest.fn();
    const sync = createMarketWidgetConfigurationSync({ write, onError });
    const running = sync.request(() => old.promise);
    sync.cancel();
    old.resolve(configuration('en-US'));
    await running;
    expect(write).not.toHaveBeenCalled();
    await sync.request(async () => configuration('zh-CN'));
    expect(onError).toHaveBeenCalledTimes(1);
    await sync.request(async () => configuration('ja-JP'));
    expect(write).toHaveBeenLastCalledWith(configuration('ja-JP'));
  });
});

describe('background-owned market widget configuration writer', () => {
  it('waits for an existing native write before masking and masks late UI writes', async () => {
    const pending = deferred<void>();
    const events: string[] = [];
    const write = jest.fn(async (value: IMarketWidgetConfiguration) => {
      events.push(value.privacyMasked ? 'masked-write' : 'write');
      if (!value.privacyMasked) await pending.promise;
    });
    const mask = jest.fn(async () => {
      events.push('mask');
    });
    const writer = createMarketWidgetConfigurationWriter({
      write,
      mask,
      isMasked: () => false,
    });
    const first = writer.write(configuration('en-US'));
    await Promise.resolve();
    const masking = writer.mask();
    const late = writer.write({
      ...configuration('zh-CN'),
      assets: [
        { kind: 'asset', assetId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
      ],
    });
    expect(mask).not.toHaveBeenCalled();
    pending.resolve();
    await Promise.all([first, masking, late]);
    expect(events).toEqual(['write', 'mask', 'masked-write']);
    expect(write).toHaveBeenLastCalledWith({
      ...configuration('zh-CN'),
      assets: [],
      privacyMasked: true,
    });
  });

  it('retains the privacy latch after a failed mask and allows retrying the native operation', async () => {
    const write = jest.fn(async () => undefined);
    const mask = jest
      .fn()
      .mockRejectedValueOnce(new Error('disk'))
      .mockResolvedValue(undefined);
    const writer = createMarketWidgetConfigurationWriter({
      write,
      mask,
      isMasked: () => false,
    });
    await expect(writer.mask()).rejects.toThrow('disk');
    await writer.write(configuration('en-US'));
    expect(write).toHaveBeenLastCalledWith({
      ...configuration('en-US'),
      privacyMasked: true,
    });
    await writer.mask();
    expect(mask).toHaveBeenCalledTimes(2);
  });

  it('checks runtime privacy when each write executes and resumes only in a replacement runtime', async () => {
    const write = jest.fn(async () => undefined);
    let masked = false;
    const createWriter = () =>
      createMarketWidgetConfigurationWriter({
        write,
        mask: async () => undefined,
        isMasked: () => masked,
      });
    const previous = createWriter();
    const queued = previous.write(configuration('en-US'));
    masked = true;
    await queued;
    expect(write).toHaveBeenLastCalledWith({
      ...configuration('en-US'),
      privacyMasked: true,
    });
    await previous.mask();
    masked = false;
    await previous.write(configuration('en-US'));
    expect(write).toHaveBeenLastCalledWith({
      ...configuration('en-US'),
      privacyMasked: true,
    });
    await createWriter().write(configuration('en-US'));
    expect(write).toHaveBeenLastCalledWith(configuration('en-US'));
  });
});

describe('market widget deep link identity', () => {
  it('accepts only an opaque session for an Android editor handoff', () => {
    expect(
      parseMarketWidgetLinkUrl(
        'onekey-wallet://market_widget_config?editorSession=4BDFEB88-A55D-4A91-BEDB-DF13ACFAEA39',
      ).target,
    ).toEqual({
      kind: 'editor',
      editorSession: '4bdfeb88-a55d-4a91-bedb-df13acfaea39',
    });
  });

  it('routes editor links by stable profile identity or widget family', () => {
    expect(
      parseMarketWidgetLinkUrl('onekey-wallet://market_widget_config'),
    ).toEqual({
      matches: true,
      target: { kind: 'editor' },
    });
    expect(
      parseMarketWidgetLinkUrl('onekey-wallet://market_widget_config?kind=list')
        .target,
    ).toEqual({
      kind: 'editor',
      widgetKind: 'list',
    });
    expect(
      parseMarketWidgetLinkUrl(
        'onekey-wallet://market_widget_config?kind=single',
      ).target,
    ).toEqual({
      kind: 'editor',
      widgetKind: 'single',
    });
    expect(
      parseMarketWidgetLinkUrl(
        'onekey-wallet://market_widget_config?profileId=4BDFEB88-A55D-4A91-BEDB-DF13ACFAEA39',
      ).target,
    ).toEqual({
      kind: 'editor',
      profileId: '4bdfeb88-a55d-4a91-bedb-df13acfaea39',
    });
  });

  it('recognizes a legacy setup link for an unconfigured placement', () => {
    expect(
      parseMarketWidgetLinkUrl('onekey-wallet://market_widget_config?setup=1')
        .target,
    ).toEqual({ kind: 'editor' });
  });

  it('shows the iOS binding hint only for multiple unbound widgets of the active kind', () => {
    const base = {
      isNativeIOS: true,
      kind: 'single' as const,
      unboundCounts: { single: 2, list: 1 },
    };
    expect(shouldShowMarketWidgetBindingHint(base)).toBe(true);
    expect(shouldShowMarketWidgetBindingHint({ ...base, kind: 'list' })).toBe(
      false,
    );
    expect(
      shouldShowMarketWidgetBindingHint({
        ...base,
        unboundCounts: { single: 1 },
      }),
    ).toBe(false);
    expect(
      shouldShowMarketWidgetBindingHint({ ...base, routeProfileId: 'id' }),
    ).toBe(false);
    expect(
      shouldShowMarketWidgetBindingHint({ ...base, instanceNumber: 1 }),
    ).toBe(false);
    expect(
      shouldShowMarketWidgetBindingHint({ ...base, isNativeIOS: false }),
    ).toBe(false);
  });

  it('opens the editor for the list identified by the tapped gear', () => {
    const id = '4BDFEB88-A55D-4A91-BEDB-DF13ACFAEA39';
    expect(
      parseMarketWidgetLinkUrl(
        `onekey-wallet://market_widget_config?kind=list&profileId=${id}`,
      ).target,
    ).toEqual({
      kind: 'editor',
      widgetKind: 'list',
      profileId: id.toLowerCase(),
    });
  });

  it.each([
    '?setup=0',
    '?setup=1&kind=list',
    '?editorSession=',
    '?editorSession=123',
    '?editorSession=4bdfeb88-a55d-4a91-bedb-df13acfaea39&kind=list',
    '?profileId=',
    '?profileId=bitcoin',
    '?profileId=4bdfeb88-a55d-4a91-bedb-df13acfaea39&kind=large',
    '?profileId=bad&kind=list',
    '?kind=single&kind=list',
    '?profileId=4bdfeb88-a55d-4a91-bedb-df13acfaea39&profileId=4bdfeb88-a55d-4a91-bedb-df13acfaea39',
    '?kind=large',
    '?assetId=bitcoin',
    '?__proto__=single',
    '/private?kind=single',
    '?kind=single#fragment',
  ])('rejects ambiguous or malformed editor identity: %s', (suffix) => {
    expect(
      parseMarketWidgetLinkUrl(`onekey-wallet://market_widget_config${suffix}`),
    ).toEqual({ matches: true });
  });

  it('distinguishes an asset listing from a chain token and native token', () => {
    expect(
      parseMarketWidgetLinkUrl('onekey-wallet://market_widget?assetId=bitcoin')
        .target,
    ).toEqual({ kind: 'asset', assetId: 'bitcoin' });
    expect(
      parseMarketWidgetLinkUrl(
        'onekey-wallet://market_widget?chainId=sui--mainnet&contractAddress=0x2%3A%3Asui%3A%3ASUI&isNative=true',
      ).target,
    ).toEqual({
      kind: 'token',
      chainId: 'sui--mainnet',
      contractAddress: '0x2::sui::SUI',
      isNative: true,
    });
    expect(
      parseMarketWidgetLinkUrl(
        'onekey-wallet://market_widget?chainId=evm--1&contractAddress=&isNative=true',
      ).target,
    ).toEqual({
      kind: 'token',
      chainId: 'evm--1',
      contractAddress: '',
      isNative: true,
    });
    expect(
      parseMarketWidgetLinkUrl('onekey-wallet://market_widget').target,
    ).toEqual({ kind: 'home' });
  });

  it.each([
    '?assetId=bitcoin&assetId=ethereum',
    '?__proto__=bitcoin',
    '?assetId=bitcoin&chainId=evm--1',
    '?assetId=..%2Fprivate',
    '?chainId=evm--1&contractAddress=',
    '?chainId=evm--1&contractAddress=0xabc&isNative=1',
    '?chainId=evm--1&contractAddress=%3Cscript%3E',
    '?chainId=evm--1&contractAddress=0xabc&url=https%3A%2F%2Fevil.test',
    '/unexpected?assetId=bitcoin',
    '?assetId=bitcoin#redirect',
  ])('rejects ambiguous or unsafe input %s', (suffix) => {
    expect(
      parseMarketWidgetLinkUrl(`onekey-wallet://market_widget${suffix}`),
    ).toEqual({ matches: true, target: undefined });
  });

  it('does not claim existing deep link paths or untrusted schemes', () => {
    expect(
      parseMarketWidgetLinkUrl(
        'onekey-wallet://market_detail?coinGeckoId=bitcoin',
      ).matches,
    ).toBe(false);
    expect(
      parseMarketWidgetLinkUrl('https://market_widget?assetId=bitcoin').matches,
    ).toBe(false);
  });
});
