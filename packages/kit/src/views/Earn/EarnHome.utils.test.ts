import * as queryString from 'query-string';

import {
  EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS,
  getEarnFocusState,
  getEarnHomeCategoryRequest,
  getEarnHomeLayout,
  getEarnHomeOffersRequest,
  getEarnHomeSelectionRequestAt,
  getNextEarnPageBannerLoadStatus,
  parseEarnHomeFocusProtocols,
  parseEarnHomeOpenCategory,
  parseEarnHomeRequestAt,
} from './EarnHome.utils';
import { getEarnExpandTabRoute } from './openExtensionEarnHomeInExpandTab';

import type { IEarnExpandTabTarget } from './openExtensionEarnHomeInExpandTab';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

it('keeps an initialized Desktop Earn tab active only while still selected', () => {
  expect(getEarnFocusState({ isFocus: true, isHideByModal: true })).toEqual({
    isVisibleFocus: false,
    isDataActive: false,
  });
  expect(
    getEarnFocusState({
      isFocus: true,
      isHideByModal: true,
      keepDataActiveWhileCovered: true,
    }),
  ).toEqual({ isVisibleFocus: false, isDataActive: true });
  expect(
    getEarnFocusState({
      isFocus: false,
      isHideByModal: true,
      keepDataActiveWhileCovered: true,
    }),
  ).toEqual({ isVisibleFocus: false, isDataActive: false });
});

describe('getEarnHomeSelectionRequestAt', () => {
  it('uses the latest params of a plain home handoff with the original path', () => {
    expect(
      getEarnHomeSelectionRequestAt({
        path: '/defi?openAt=1',
        params: { openAt: '2' },
      }),
    ).toBe(2);
  });

  it.each<IEarnExpandTabTarget>([
    { kind: 'home', mode: 'borrow' },
    { kind: 'home', tab: 'portfolio' },
    { kind: 'home', openCategory: 'stable' },
    { kind: 'home', openSymbol: 'USDC' },
    { kind: 'offers', symbol: 'USDC', networkId: 'evm--1' },
    {
      kind: 'vault',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'morpho',
    },
    {
      kind: 'reserve',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
    },
  ])('ignores a targeted handoff even with cleared params (%j)', (target) => {
    const route = getEarnExpandTabRoute(target, 1);
    expect(
      getEarnHomeSelectionRequestAt({
        path: `${route.path}?${new URLSearchParams(route.params)}`,
        params: { openAt: '1' },
      }),
    ).toBeUndefined();
  });

  it.each([undefined, 0, -1, '1.5', 'NaN', Infinity, Number.MAX_VALUE])(
    'ignores an invalid effective openAt (%s)',
    (openAt) => {
      expect(
        getEarnHomeSelectionRequestAt({
          path: '/defi?openAt=1',
          params: { openAt },
        }),
      ).toBeUndefined();
    },
  );

  it('ignores in-app navigation and duplicate query keys', () => {
    const params = { openAt: '2', openCategory: 'stable' };
    expect(
      getEarnHomeSelectionRequestAt({ path: '/defi?openAt=1', params }),
    ).toBeUndefined();
    expect(getEarnHomeSelectionRequestAt({ params })).toBeUndefined();
    expect(
      getEarnHomeSelectionRequestAt({
        path: '/defi?openAt=1&openAt=2',
        params: { openAt: '2' },
      }),
    ).toBeUndefined();
  });
});

describe('getEarnHomeOffersRequest', () => {
  // The params the expand tab's hash router (getStateFromPath.ext) reads back
  // from the address the popup writes (extUtils.buildExtRouteUrl)
  const offersParams = (
    target: Parameters<typeof getEarnExpandTabRoute>[0],
    openAt = 1_733_456_789_000,
  ) =>
    queryString.parse(
      new URLSearchParams(
        getEarnExpandTabRoute(target, openAt).params,
      ).toString(),
    );

  it("reads the token's Earn window from the popup's address", () => {
    expect(
      getEarnHomeOffersRequest(
        offersParams({
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--1',
          logoURI: 'https://token.logo/usdc.png?size=64&fmt=png',
          allNetworks: true,
        }),
      ),
    ).toEqual({
      symbol: 'USDC',
      networkId: 'evm--1',
      allNetworks: true,
      logoURI: 'https://token.logo/usdc.png?size=64&fmt=png',
      at: 1_733_456_789_000,
    });
    expect(
      getEarnHomeOffersRequest(
        offersParams({ kind: 'offers', symbol: 'ETH', networkId: 'evm--1' }),
      ),
    ).toEqual({
      symbol: 'ETH',
      networkId: 'evm--1',
      allNetworks: false,
      logoURI: undefined,
      at: 1_733_456_789_000,
    });
  });

  it('takes the token logo only from an https address', () => {
    const logoOf = (logoURI: string) =>
      getEarnHomeOffersRequest(
        offersParams({
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--1',
          logoURI,
        }),
      )?.logoURI;
    expect(logoOf('https://token.logo/usdc.png')).toBe(
      'https://token.logo/usdc.png',
    );
    expect(logoOf('http://token.logo/usdc.png')).toBeUndefined();
    expect(logoOf('data:image/png;base64,AAAA')).toBeUndefined();
  });

  it("reads the vault's offer and the campaign's utm the popup hands over", () => {
    expect(
      getEarnHomeOffersRequest(
        offersParams({
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--1',
          offerKey: 'morpho:evm--1:0xvault',
          utm: {
            utmSource: 'twitter',
            utmMedium: 'social',
            utmCampaign: 'usdc-vault',
          },
        }),
      ),
    ).toEqual({
      symbol: 'USDC',
      networkId: 'evm--1',
      allNetworks: false,
      logoURI: undefined,
      offerKey: 'morpho:evm--1:0xvault',
      utm: {
        utmSource: 'twitter',
        utmMedium: 'social',
        utmCampaign: 'usdc-vault',
      },
      at: 1_733_456_789_000,
    });
    // A part of the attribution is kept; an empty offer or utm is none
    expect(
      getEarnHomeOffersRequest({
        earnSymbol: 'USDC',
        earnNetworkId: 'evm--1',
        earnOfferKey: '',
        earnUtmCampaign: 'usdc-vault',
        earnUtmSource: '',
        openAt: '1733456789000',
      }),
    ).toEqual(
      expect.objectContaining({
        offerKey: undefined,
        utm: { utmCampaign: 'usdc-vault' },
      }),
    );
    expect(
      getEarnHomeOffersRequest({
        earnSymbol: 'USDC',
        earnNetworkId: 'evm--1',
        openAt: '1733456789000',
      }),
    ).toEqual(expect.objectContaining({ offerKey: undefined, utm: undefined }));
  });

  it('clears every param of a handled request', () => {
    expect(EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS).toStrictEqual({
      earnSymbol: undefined,
      earnNetworkId: undefined,
      earnAllNetworks: undefined,
      earnLogoURI: undefined,
      earnOfferKey: undefined,
      earnPayUsdc: undefined,
      earnUtmSource: undefined,
      earnUtmMedium: undefined,
      earnUtmCampaign: undefined,
      earnGuide: undefined,
    });
    const written = offersParams({
      kind: 'offers',
      symbol: 'USDC',
      networkId: 'evm--1',
      logoURI: 'https://token.logo/usdc.png',
      allNetworks: true,
      offerKey: 'morpho:evm--1:0xvault',
      payUsdc: true,
      guide: true,
      utm: { utmSource: 'x', utmMedium: 'y', utmCampaign: 'z' },
    });
    const left = Object.keys(written).filter(
      (key) =>
        key !== 'openAt' &&
        !Object.prototype.hasOwnProperty.call(
          EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS,
          key,
        ),
    );
    expect(left).toEqual([]);
  });

  it('handles a request once', () => {
    const target = {
      kind: 'offers',
      symbol: 'USDC',
      networkId: 'evm--1',
    } as const;
    const params = offersParams(target);
    const request = getEarnHomeOffersRequest(params);
    expect(request).toBeDefined();
    expect(getEarnHomeOffersRequest(params, request?.at)).toBeUndefined();
    // The next press is a new request
    const nextParams = {
      ...params,
      ...EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS,
      ...offersParams(target, 1_733_456_799_000),
    };
    const next = getEarnHomeOffersRequest(nextParams, request?.at);
    expect(next).toEqual(expect.objectContaining({ at: 1_733_456_799_000 }));
    expect(getEarnHomeOffersRequest(nextParams, next?.at)).toBeUndefined();
  });

  it('ignores the home without a complete request', () => {
    expect(getEarnHomeOffersRequest(undefined)).toBeUndefined();
    expect(
      getEarnHomeOffersRequest({ tab: 'portfolio', openAt: '1733456789000' }),
    ).toBeUndefined();
    expect(
      getEarnHomeOffersRequest({ earnSymbol: 'USDC', openAt: '1733456789000' }),
    ).toBeUndefined();
    expect(
      getEarnHomeOffersRequest({ earnSymbol: 'USDC', earnNetworkId: 'evm--1' }),
    ).toBeUndefined();
  });
  it("reads the guide's window from the popup's address (GUIDE-01)", () => {
    expect(
      getEarnHomeOffersRequest(
        offersParams({
          kind: 'offers',
          symbol: 'USDC',
          networkId: 'evm--8453',
          guide: true,
        }),
      ),
    ).toEqual({
      symbol: 'USDC',
      networkId: 'evm--8453',
      allNetworks: false,
      guide: true,
      at: 1_733_456_789_000,
    });
  });
});

describe("the home's kind and portfolio requests", () => {
  // As the expand tab reads them back from the address the popup or a
  // narrow side panel writes
  const homeParams = (target: Parameters<typeof getEarnExpandTabRoute>[0]) =>
    queryString.parse(
      new URLSearchParams(getEarnExpandTabRoute(target, 1).params).toString(),
    );

  it("reads the kind whose list opens, from the app's params or an address", () => {
    expect(parseEarnHomeOpenCategory('eth')).toBe('eth');
    expect(
      parseEarnHomeOpenCategory(
        homeParams({ kind: 'home', openCategory: 'stable' }).openCategory,
      ),
    ).toBe('stable');
    // Others is no kind to compare, and an address can carry anything
    expect(parseEarnHomeOpenCategory('other')).toBeUndefined();
    expect(parseEarnHomeOpenCategory('toString')).toBeUndefined();
    expect(parseEarnHomeOpenCategory(['eth'])).toBeUndefined();
    expect(parseEarnHomeOpenCategory(undefined)).toBeUndefined();
  });

  it("asks for the kind's list once per press, from the app's params or an address", () => {
    expect(
      getEarnHomeCategoryRequest({ openCategory: 'eth', openAt: 5 }),
    ).toEqual({ category: 'eth', at: 5 });
    expect(
      getEarnHomeCategoryRequest(
        homeParams({ kind: 'home', openCategory: 'stable' }),
      ),
    ).toEqual({ category: 'stable', at: 1 });
    // A kind without its time is no request; a time alone is a token row's
    expect(getEarnHomeCategoryRequest({ openCategory: 'eth' })).toBeUndefined();
    expect(getEarnHomeCategoryRequest({ openAt: 5 })).toBeUndefined();
    expect(
      getEarnHomeCategoryRequest({ openCategory: 'other', openAt: 5 }),
    ).toBeUndefined();
    expect(getEarnHomeCategoryRequest(undefined)).toBeUndefined();
  });

  it('reads the protocols My portfolio scrolls to, lowercased as its cards match them', () => {
    expect(parseEarnHomeFocusProtocols(['Morpho', 'aave'])).toEqual([
      'morpho',
      'aave',
    ]);
    expect(
      parseEarnHomeFocusProtocols(
        homeParams({
          kind: 'home',
          tab: 'portfolio',
          focusProtocols: ['morpho', 'aave'],
        }).focusProtocols,
      ),
    ).toEqual(['morpho', 'aave']);
    expect(parseEarnHomeFocusProtocols(['', 3, ' '])).toBeUndefined();
    expect(parseEarnHomeFocusProtocols(undefined)).toBeUndefined();
    // Anything else names none
    expect(parseEarnHomeFocusProtocols({ nativeEvent: {} })).toBeUndefined();
  });
});

describe('parseEarnHomeRequestAt', () => {
  it('reads the time from a number or the string an address carries', () => {
    expect(parseEarnHomeRequestAt(1_733_456_789_000)).toBe(1_733_456_789_000);
    expect(parseEarnHomeRequestAt('1733456789000')).toBe(1_733_456_789_000);
    expect(parseEarnHomeRequestAt('soon')).toBeUndefined();
    expect(parseEarnHomeRequestAt(undefined)).toBeUndefined();
  });
});

describe('getNextEarnPageBannerLoadStatus', () => {
  it('stops the skeleton after an unresolved request fails', () => {
    expect(
      getNextEarnPageBannerLoadStatus({
        currentStatus: 'loading',
        event: 'requestFailed',
      }),
    ).toBe('retryableError');
  });

  it('shows the skeleton again while retrying after a failure', () => {
    expect(
      getNextEarnPageBannerLoadStatus({
        currentStatus: 'retryableError',
        event: 'requestStarted',
      }),
    ).toBe('loading');
  });

  it.each(['requestStarted', 'requestFailed'] as const)(
    'preserves a resolved layout when a refresh emits %s',
    (event) => {
      expect(
        getNextEarnPageBannerLoadStatus({
          currentStatus: 'resolved',
          event,
        }),
      ).toBe('resolved');
    },
  );

  it('resolves a successful retry', () => {
    expect(
      getNextEarnPageBannerLoadStatus({
        currentStatus: 'retryableError',
        event: 'requestResolved',
      }),
    ).toBe('resolved');
  });
});

describe('getEarnHomeLayout', () => {
  it('keeps the desktop design at 768 px and wider, whatever the phase', () => {
    expect(
      getEarnHomeLayout({ isDesktopDesign: true, isPhoneHome: true }),
    ).toBe('desktop');
    expect(
      getEarnHomeLayout({ isDesktopDesign: true, isPhoneHome: false }),
    ).toBe('desktop');
  });

  it("gives phones the phone design's home once its phase is on", () => {
    expect(
      getEarnHomeLayout({ isDesktopDesign: false, isPhoneHome: true }),
    ).toBe('phone');
  });

  it("keeps today's phone home while the phase is off", () => {
    expect(
      getEarnHomeLayout({ isDesktopDesign: false, isPhoneHome: false }),
    ).toBe('legacyPhone');
  });
});
