/** @jest-environment jsdom */

import { StrictMode, createContext, useContext, useEffect } from 'react';
import type { ContextType, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { createStore } from 'jotai';

import { useAmountKeypadRaise } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';

import { EarnAmountBoxCarryContext } from '../../../Staking/components/StakingAmountInput';
import { EarnOutcomeCarryContext } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import { EARN_GUIDE_VAULT } from '../../components/desktopHome/earnGuide.utils';
import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';

import { EarnFormRunningContext } from './earnFormRunning';
import {
  EarnOfferRow,
  EarnOffersDeposit,
  useWarmOfferForm,
} from './EarnOffersDeposit';
import { readEarnOffersSheet } from './phone/earnOffersSheetStore';

import type { IEarnDepositDoneInfo } from './EarnDepositDone';
import type { IEarnNetworkAssets } from './useEarnNetworkAssets';
import type { IManagePositionPayWith } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

const mockOnDeposited = jest.fn<
  void,
  [string, IEarnDepositDoneInfo, (() => boolean)?]
>();
const mockSelectorStore = createStore();
let mockCurrentForm: {
  catalogProtocol?: unknown;
  provider?: string;
  footerActionOverride?: { disabled?: boolean; allowStatusQuery?: boolean };
  utm?: { utmSource?: string };
  onDeposited?: (
    amount?: string,
    info?: {
      amount?: string;
      symbol?: string;
      receiptOutcome?: IEarnDepositDoneInfo['outcome'];
    },
  ) => void;
  onAmountChange?: (amount: string) => void;
  initialAmount?: string;
  payWith?: {
    preferDepositToken?: boolean;
    selectedKey?: string;
    onSelectedKeyChange?: (key: string | undefined) => void;
    onHandoffAmount?: (handoff: {
      amount: string;
      symbol: string;
      payKey?: string;
    }) => void;
    onDefaultPayResolverChange?: IManagePositionPayWith['onDefaultPayResolverChange'];
    onTokenChange?: IManagePositionPayWith['onTokenChange'];
    initialAmountPayAsset?: string;
    initialAmountPaySymbol?: string;
  };
} = {};
let mockExternalOwnerToken: string | undefined;
let mockUseExternalActive = false;
const mockPopStack = jest.fn();
const mockPush = jest.fn();
const mockPushProtocolDetails = jest.fn();
let mockColumns = false;
let mockIsPhoneSheet = false;
let mockIsPhoneHome = false;
let mockKeyboardShown = false;
let mockBox: ContextType<typeof EarnAmountBoxCarryContext>;
let mockCarry: {
  current?: { label: string; values: { main: string }[] };
} | null = null;
// What the form's run reports through, as the swap form's does
let mockBeginRunning: (() => () => void) | undefined;
// What the protocol row over a form shows of its offer
let mockOfferRowProps: Record<string, unknown> = {};
let mockFormMountCount = 0;

const mockOffers = [
  {
    kind: 'protocol',
    key: 'a',
    apr: 5,
    isFixedRate: false,
    item: {
      symbol: 'USDC',
      network: { networkId: 'evm--1' },
      provider: { name: 'A', vaultName: 'Alpha', vault: '0xa' },
    },
  },
  {
    kind: 'protocol',
    key: 'b',
    apr: 4,
    isFixedRate: false,
    item: {
      symbol: 'USDC',
      network: { networkId: 'evm--1' },
      provider: { name: 'B', vaultName: 'Beta', vault: '0xb' },
    },
  },
];

let mockVisibleOffers:
  | typeof mockOffers
  | NonNullable<typeof mockHoldingFrame> = mockOffers;
let mockHoldingFrame:
  | ((
      | (typeof mockOffers)[number]
      | {
          kind: 'lending';
          key: string;
          apr: number;
          isFixedRate: false;
          offer: {
            symbol: string;
            reserveAddress: string;
            market: {
              networkId: string;
              provider: string;
              marketAddress: string;
            };
          };
        }
    ) & {
      catalogOffer: { disable?: boolean };
      catalogAsset?: { assetId: string };
    })[]
  | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    AnimatePresence: Box,
    Icon: Box,
    ScrollView: Box,
    SizableText: Box,
    Skeleton: Object.assign(Box, { BodyMd: Box }),
    Spinner: Box,
    XStack: ({
      children,
      testID,
      onPress,
      'aria-disabled': ariaDisabled,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
      'aria-disabled'?: boolean;
    }) =>
      onPress ? (
        <div
          data-testid={testID}
          aria-disabled={ariaDisabled}
          role="button"
          tabIndex={0}
          onClick={onPress}
          onKeyDown={onPress}
        >
          {children}
        </div>
      ) : (
        <div data-testid={testID} aria-disabled={ariaDisabled}>
          {children}
        </div>
      ),
    YStack: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    useIsKeyboardShown: () => mockKeyboardShown,
    useIsWebHorizontalLayout: () => !mockIsPhoneSheet,
    useMedia: () => ({ gtLg: mockColumns }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/AmountInput', () => ({
  AmountInput: () => <input />,
}));
const mockOpenAccounts = jest.fn();
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger',
  () => ({
    useAccountSelectorTrigger: () => ({
      showAccountSelector: mockOpenAccounts,
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: mockPopStack, push: mockPush }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockSelectorStore }),
  useActiveAccount: () => ({
    activeAccount: mockUseExternalActive
      ? mockSelectorStore.get(activeAccountsAtom())[0]
      : {
          account: { id: 'wallet-a' },
          indexedAccount: { id: 'indexed-a' },
        },
  }),
  useSelectedAccount: () => ({
    selectedAccount:
      mockSelectorStore.get(selectedAccountsAtom())[0] ??
      defaultSelectedAccount(),
  }),
}));
jest.mock('../../hooks/useVerifiedExternalWalletOwner', () => ({
  useVerifiedExternalWalletOwner: () => {
    const token = mockExternalOwnerToken;
    return {
      ownerToken: token,
      isReady: true,
      isCurrent: () => token === mockExternalOwnerToken,
      verifyCurrent: async () => token === mockExternalOwnerToken,
      sharedRevision: '1',
    };
  },
}));
jest.mock('../../components/desktopHome/useEarnGuideWindow', () => ({
  useEarnGuideWindow: () => ({}),
}));
jest.mock('../../earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockIsPhoneSheet,
  useEarnPhonePhase: (phase: string) => phase === 'home' && mockIsPhoneHome,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnPortfolioInvestmentsAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/utils/earnUtils', () => ({
  __esModule: true,
  default: {
    normalizeBorrowAddress: jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/earnUtils')
    >('@onekeyhq/shared/src/utils/earnUtils').default.normalizeBorrowAddress,
    isPendleProvider: () => false,
    isUSDaiProvider: jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/earnUtils')
    >('@onekeyhq/shared/src/utils/earnUtils').default.isUSDaiProvider,
    isProtocolExecutedStake: jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/earnUtils')
    >('@onekeyhq/shared/src/utils/earnUtils').default.isProtocolExecutedStake,
    shouldSendEarnProtocolVault: () => true,
  },
}));
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: createContext(''),
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
  }: {
    confirmText?: string;
    confirmButtonProps: {
      testID?: string;
      disabled?: boolean;
      onPress?: () => void;
    };
  }) => (
    <button
      type="button"
      data-testid={confirmButtonProps.testID}
      disabled={confirmButtonProps.disabled}
      onClick={confirmButtonProps.onPress}
    >
      {confirmText}
    </button>
  ),
}));
jest.mock('../../../Staking/components/UniversalStake', () => ({
  // The row by what it is given: the name, then the rate and the TVL
  ProtocolSwitchRow: ({
    testID,
    name,
    aprElement,
    tvlText,
  }: {
    testID?: string;
    name?: string;
    aprElement?: ReactNode;
    tvlText?: string;
  }) => (
    <div data-testid={testID}>
      {name}
      {aprElement}
      {tvlText ? `TVL ${tvlText}` : null}
    </div>
  ),
}));
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => ({
  EarnFormCompactContext: createContext(false),
  EarnFormOffersInlineContext: createContext(false),
  EarnOutcomeCarryContext: createContext(undefined),
}));
jest.mock('../../../Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({ earnAccount: undefined }),
}));
jest.mock('../../../Staking/hooks/useFitModalHeight', () => ({
  easeModalHeightChanges: jest.fn(),
}));
jest.mock(
  '../../../Staking/pages/ManagePosition/components/ManagePositionContent',
  () => ({
    ManagePositionContent: (
      props: typeof mockCurrentForm & { offerSwitch?: ReactNode },
    ) => {
      useEffect(() => {
        mockFormMountCount += 1;
      }, []);
      mockBox = useContext(EarnAmountBoxCarryContext);
      mockCarry = useContext(EarnOutcomeCarryContext);
      mockBeginRunning = useContext(EarnFormRunningContext);
      mockCurrentForm = props;
      return <div data-testid="deposit-form">{props.offerSwitch}</div>;
    },
    ManageSectionShell: () => null,
  }),
);
jest.mock('../../../Staking/pages/ManagePosition/hooks/useManagePage', () => ({
  EManagePositionType: { Staking: 'staking', Supply: 'supply' },
}));
jest.mock('../../components/desktopHome/earnDesktopHome.utils', () => ({
  findPositionDeposit: () => undefined,
  sumPortfolioDeposits: () => [],
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    earnClassHint: (label: string) => `compare ${label}`,
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnProtocolDetails: (...args: unknown[]) => {
      mockPushProtocolDetails(...args);
    },
  },
}));
jest.mock('../../hooks/useEarnAccountKey', () => ({
  useEarnAccountKey: () => '',
}));
jest.mock('../../utils/portfolioAccountScope', () => ({
  earnPortfolioAccountScope: ({ account }: { account?: { id: string } }) =>
    account?.id ?? '',
  earnPortfolioDataScope: () => '',
}));
jest.mock('../EarnAssetSelect/earnAssetClassLabel', () => ({
  getEarnAssetClassLabel: (_intl: unknown, assetClass: string) => assetClass,
}));
jest.mock('../EarnAssetSelect/EarnAssetLogos', () => ({
  EarnAssetLogos: () => null,
}));
jest.mock('./earnFirstFrameCache', () => ({
  catalogFrameKey: () => 'desktop-holding',
  buildOffersFirstFrameKey: () => '',
  readFirstFrame: (key: string) =>
    key === 'desktop-holding' ? mockHoldingFrame : undefined,
}));
jest.mock('./EarnOfferFacts', () => ({
  warmEarnOfferFacts: jest.fn(),
  EarnOfferFacts: ({
    offer,
    onDetails,
  }: {
    offer: (typeof mockOffers)[number];
    onDetails: (offer: (typeof mockOffers)[number]) => void;
  }) => (
    <button type="button" onClick={() => onDetails(offer)}>
      details-{offer.key}
    </button>
  ),
}));
jest.mock('./useEarnOfferDeposit', () => ({
  useEarnOfferDeposit: () => undefined,
}));
jest.mock('./EarnOfferOptionCard', () => ({
  EARN_OFFER_OPTION_HEIGHT: 64,
  EarnOfferOptionCard: ({
    offer,
    onSelect,
    onOpen,
    facts,
    payRoute,
    disabled,
    ...rest
  }: {
    offer: (typeof mockOffers)[number];
    onSelect?: (offer: (typeof mockOffers)[number]) => void;
    // The phone form's one card opens the Offers page
    onOpen?: (offer: (typeof mockOffers)[number]) => void;
    facts?: ReactNode;
    payRoute?: string;
    disabled?: boolean;
  }) => (
    <div
      data-testid={`offer-card-${offer.key}`}
      data-pay-route={payRoute}
      data-disabled={disabled ? 'true' : undefined}
      data-opens={onOpen ? 'true' : undefined}
      // A card's hover no longer previews another offer's result (EARN-21)
      data-previews={'onPreview' in rest ? 'true' : undefined}
    >
      <button
        type="button"
        onClick={() => (onOpen ? onOpen(offer) : onSelect?.(offer))}
      >
        {offer.key}
      </button>
      {facts}
    </div>
  ),
}));
jest.mock('./earnRouter.utils', () => ({
  BETTER_RATE_MIN_GAIN: 1,
  getEarnPaymentAssetId:
    jest.requireActual<typeof import('./earnRouter.utils')>(
      './earnRouter.utils',
    ).getEarnPaymentAssetId,
  parseEarnProtocolOfferKey:
    jest.requireActual<typeof import('./earnRouter.utils')>(
      './earnRouter.utils',
    ).parseEarnProtocolOfferKey,
  parsePickedPayTokenKey:
    jest.requireActual<typeof import('./earnRouter.utils')>(
      './earnRouter.utils',
    ).parsePickedPayTokenKey,
}));
jest.mock('./earnRouterModalSize', () => ({
  EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH: 500,
}));
jest.mock('./EarnRouterOffer', () => ({
  buildOfferRowProps: () => mockOfferRowProps,
  getOfferSymbol: (
    offer: (typeof mockOffers)[number] | { offer: { symbol: string } },
  ) => ('item' in offer ? offer.item.symbol : offer.offer.symbol),
  getOfferTarget: (
    offer:
      | (typeof mockOffers)[number]
      | { offer: { market: { provider: string } } },
  ) =>
    'item' in offer
      ? `${offer.item.provider.name} ${offer.item.provider.vaultName}`
      : offer.offer.market.provider,
  getOfferLogo: (offer: (typeof mockOffers)[number]) => `${offer.key}.png`,
  useEarnRouterOffers: () => ({ offers: mockVisibleOffers, isLoaded: true }),
}));
jest.mock('./useEarnNetworkAssets', () => ({
  ...jest.requireActual<typeof import('./useEarnNetworkAssets')>(
    './useEarnNetworkAssets',
  ),
  getOfferNetwork: () => ({}),
  getOfferNetworkId: (offer: {
    offer?: { market?: { networkId?: string } };
    item?: { network?: { networkId: string } };
  }) =>
    offer.offer?.market?.networkId ??
    offer.item?.network?.networkId ??
    'evm--1',
}));
jest.mock('./warmEarnDepositFormData', () => ({
  warmEarnDepositFormData: jest.fn(),
}));

const originalDesktop = platformEnv.isDesktop;
afterEach(() => {
  platformEnv.isDesktop = originalDesktop;
});

beforeEach(() => {
  mockHoldingFrame = undefined;
  mockOnDeposited.mockReset();
  mockPopStack.mockReset();
  mockPush.mockReset();
  mockPushProtocolDetails.mockReset();
  mockColumns = false;
  mockIsPhoneSheet = false;
  mockIsPhoneHome = false;
  mockKeyboardShown = false;
  mockCurrentForm = {};
  mockBox = null;
  mockExternalOwnerToken = undefined;
  mockUseExternalActive = false;
  mockCarry = null;
  mockBeginRunning = undefined;
  mockOfferRowProps = {};
  mockVisibleOffers = mockOffers;
  platformEnv.isNative = false;
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'wallet-a',
      indexedAccountId: 'indexed-a',
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), {
    0: { ...defaultActiveAccountInfo(), ready: true },
  });
  mockSelectorStore.set(activeAccountEpochAtom(), { 0: 1 });
});

it('keeps a recommended second offer and blocks an unavailable candidate even on a disabled-only network', () => {
  platformEnv.isDesktop = true;
  const [first, preferred] = mockOffers;
  const base = {
    ...first,
    key: 'base',
    item: { ...first.item, network: { networkId: 'evm--8453' } },
    catalogOffer: { disable: true },
  };
  mockHoldingFrame = [
    { ...first, catalogOffer: { disable: false } },
    { ...preferred, catalogOffer: { disable: false } },
    base,
  ];
  const onOfferChange = jest.fn();
  const props = {
    symbol: 'USDC',
    networkId: 'evm--1',
    offerKey: 'b',
    onOfferChange,
  };
  const view = render(<EarnOffersDeposit {...props} />);
  expect(onOfferChange.mock.calls).toEqual([['b']]);
  expect(
    screen.getByTestId('offer-card-base').getAttribute('data-disabled'),
  ).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'base' }));
  expect(onOfferChange.mock.calls).toEqual([['b']]);
  view.rerender(
    <EarnOffersDeposit
      {...props}
      assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--8453' }}
    />,
  );
  expect(screen.queryByTestId('offer-card-b')).toBeNull();
  expect(
    screen.getByTestId('offer-card-base').getAttribute('data-disabled'),
  ).toBe('true');
  expect(onOfferChange.mock.calls).toEqual([['b']]);
});

it.each([
  ['catalog', 'id'],
  ['catalog', 'network'],
  ['catalog', 'symbol'],
  ['legacy', 'id'],
  ['legacy', 'network'],
  ['legacy', 'symbol'],
])(
  'opens only the Base USDC vault for the guide despite a %s %s collision',
  (source, collision) => {
    platformEnv.isDesktop = true;
    mockIsPhoneSheet = source === 'legacy';
    const [first] = mockOffers;
    const offerKey = `evm--8453-morpho-${EARN_GUIDE_VAULT}`;
    const target = {
      ...first,
      key: 'guide-vault',
      ...(source === 'catalog' && { catalogOffer: { disable: false } }),
      item: {
        ...first.item,
        network: { networkId: 'evm--8453' },
        provider: {
          name: 'Morpho',
          vaultName: 'Base',
          vault: EARN_GUIDE_VAULT,
        },
      },
    };
    mockVisibleOffers = [
      {
        ...target,
        key: collision === 'id' ? offerKey : 'other',
        item: {
          ...target.item,
          symbol: collision === 'symbol' ? 'USDT' : 'USDC',
          network:
            collision === 'network' ? first.item.network : target.item.network,
          provider:
            collision === 'id' ? first.item.provider : target.item.provider,
        },
      },
      target,
    ];
    const onOfferChange = jest.fn();
    render(
      <EarnOffersDeposit
        isGuide
        onOfferChange={onOfferChange}
        symbol="USDC"
        networkId="evm--8453"
        offerKey={offerKey}
      />,
    );
    expect(onOfferChange.mock.calls).toEqual([[target.key]]);
    if (source === 'catalog') {
      expect(mockCurrentForm.catalogProtocol).toBe(target.item);
    }
  },
);

it('does not adopt a different catalog vault on first read without an explicit selection', () => {
  platformEnv.isDesktop = true;
  const [first] = mockOffers;
  const replacement = {
    ...first.item,
    provider: { ...first.item.provider, vault: '0xc' },
  };
  mockHoldingFrame = [
    {
      ...first,
      catalogOffer: { disable: false },
      catalogAsset: { assetId: 'usdc' },
      item: replacement,
    },
  ];
  const onOfferChange = jest.fn();
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      offerKey={first.key}
      depositRoute={JSON.stringify(['protocol', 'evm--1', 'usdc', 'a', '0xa'])}
      assetPick={{ kind: 'token', symbol: 'USDC', assetId: 'usdc' }}
      onOfferChange={onOfferChange}
    />,
  );
  expect(screen.getByTestId('earn-offer-first-choice')).toBeDefined();
  expect(screen.queryByTestId('earn-offer-loading-form')).toBeNull();
  expect(screen.getByTestId('earn-offer-waiting-choice')).toBeTruthy();
  expect(onOfferChange).not.toHaveBeenCalled();
  expect(mockCurrentForm.onAmountChange).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: first.key }));
  expect(mockCurrentForm.catalogProtocol).toBe(replacement);
});

it.each(['vault', 'reserve', 'market'])(
  'disables the open form if the same catalog ID moves to a different %s',
  (field) => {
    platformEnv.isDesktop = true;
    const [first] = mockOffers;
    const frame = (
      replacement: boolean,
    ): NonNullable<typeof mockHoldingFrame> => {
      const base = {
        key: first.key,
        apr: 5,
        catalogOffer: { disable: false },
        catalogAsset: { assetId: 'usdc' },
      };
      return field === 'vault'
        ? [
            {
              ...first,
              ...base,
              item: {
                ...first.item,
                provider: {
                  ...first.item.provider,
                  vault: replacement ? '0xc' : '0xa',
                },
              },
            },
          ]
        : [
            {
              ...base,
              kind: 'lending',
              isFixedRate: false,
              offer: {
                symbol: 'USDC',
                reserveAddress:
                  replacement && field === 'reserve' ? '0x99' : '0x12',
                market: {
                  networkId: 'evm--1',
                  provider: 'aave',
                  marketAddress:
                    replacement && field === 'market' ? '0x99' : '0x34',
                },
              },
            },
          ];
    };
    mockVisibleOffers = frame(false);
    const draw = () => (
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey={first.key}
        routesBeside
      />
    );
    const view = render(draw());
    const original = mockCurrentForm.catalogProtocol;
    expect(screen.getByTestId('offer-card-a')).toBeTruthy();
    expect(mockCurrentForm.onAmountChange).toBeDefined();
    expect(mockCurrentForm.footerActionOverride).toBeUndefined();
    mockVisibleOffers = frame(true);
    view.rerender(draw());
    expect(mockCurrentForm.footerActionOverride?.disabled).toBe(true);
    expect(mockCurrentForm.footerActionOverride).toMatchObject({
      isCatalogOfferUnavailable: true,
    });
    expect(mockCurrentForm.catalogProtocol).toBe(original);
    expect(screen.queryByTestId('offer-card-a')).toBeNull();
    mockVisibleOffers = frame(false);
    view.rerender(draw());
    expect(mockCurrentForm.footerActionOverride).toBeUndefined();
  },
);

it.each([false, true])(
  'switches sources on resize without changing the selected vault or a running deposit (offerOnly=%s)',
  (offerOnly) => {
    platformEnv.isDesktop = true;
    const [, preferred] = mockOffers;
    const desktop = {
      ...preferred,
      key: 'protocol:usdc-b',
      catalogOffer: { disable: false },
    };
    const narrow = { ...preferred, key: 'evm--1-B-0xb' };
    mockHoldingFrame = [desktop];
    mockVisibleOffers = [
      {
        ...narrow,
        key: 'evm--1-B-0xc',
        item: {
          ...narrow.item,
          provider: { ...narrow.item.provider, vault: '0xc' },
        },
      },
      narrow,
    ];
    const onOfferChange = jest.fn();
    const draw = () => (
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey={desktop.key}
        offerOnly={offerOnly}
        onOfferChange={onOfferChange}
      />
    );
    const view = render(draw());
    expect(mockCurrentForm.catalogProtocol).toBe(preferred.item);
    let finish: (() => void) | undefined;
    act(() => {
      finish = mockBeginRunning?.();
    });
    mockIsPhoneSheet = true;
    view.rerender(draw());
    expect(onOfferChange.mock.calls).toEqual([[desktop.key]]);
    act(() => finish?.());
    expect(onOfferChange).toHaveBeenLastCalledWith(narrow.key);
    expect(mockCurrentForm.catalogProtocol).toBeUndefined();
    expect(mockCurrentForm.footerActionOverride).toBeUndefined();
    mockIsPhoneSheet = false;
    view.rerender(draw());
    expect(onOfferChange.mock.calls).toEqual([
      [desktop.key],
      [narrow.key],
      [desktop.key],
    ]);
    expect(mockCurrentForm.catalogProtocol).toBe(preferred.item);
  },
);

it('keeps a missing product disabled after narrowing and drops its catalog read shortcut', () => {
  platformEnv.isDesktop = true;
  const [first, other] = mockOffers;
  mockHoldingFrame = [{ ...first, catalogOffer: { disable: false } }];
  mockVisibleOffers = [other];
  const onOfferChange = jest.fn();
  const draw = () => (
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      offerKey={first.key}
      onOfferChange={onOfferChange}
    />
  );
  const view = render(draw());
  mockIsPhoneSheet = true;
  view.rerender(draw());
  expect(onOfferChange.mock.calls).toEqual([[first.key]]);
  expect(mockCurrentForm.footerActionOverride?.disabled).toBe(true);
  expect(mockCurrentForm.catalogProtocol).toBeUndefined();
});

it('does not reuse a holding recommendation after switching between namesakes', () => {
  platformEnv.isDesktop = true;
  const [first, second] = mockOffers;
  const preferred = {
    ...first,
    catalogAsset: { assetId: 'native' },
    catalogOffer: { disable: false },
  };
  mockHoldingFrame = [preferred];
  const replacement = {
    ...second,
    catalogAsset: { assetId: 'bridged' },
    catalogOffer: { disable: false },
  };
  mockVisibleOffers = [replacement];
  const draw = (assetId: string) => (
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      offerKey={preferred.key}
      depositRoute={JSON.stringify(['protocol', 'evm--1', 'usdc', 'a', '0xa'])}
      assetPick={{ kind: 'token', symbol: 'USDC', assetId }}
    />
  );
  const view = render(draw('native'));
  expect(mockCurrentForm.provider).toBe('A');
  view.rerender(draw('bridged'));
  expect(screen.getByTestId('deposit-form')).toBeTruthy();
  expect(mockCurrentForm.provider).toBe('B');
});

it.each([
  ['evm', 'evm--1', 'sol--101'],
  ['sol', 'sol--101', 'evm--1'],
])(
  'keeps the clicked public offer and lets a %s account pick a usable offer',
  (impl, supported, unsupported) => {
    platformEnv.isDesktop = true;
    const accountId = `watching--${impl}--test`;
    mockOpenAccounts.mockClear();
    mockUseExternalActive = true;
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'watching',
        othersWalletAccountId: accountId,
      },
    });
    mockSelectorStore.set(activeAccountsAtom(), {
      0: {
        ...defaultActiveAccountInfo(),
        ready: true,
        dbAccount: {
          id: accountId,
          name: 'Watch',
          type: undefined,
          path: '',
          coinType: impl === 'sol' ? '501' : '60',
          impl,
          pub: '',
          address:
            impl === 'sol'
              ? '11111111111111111111111111111111'
              : '0x1111111111111111111111111111111111111111',
          addresses: {},
        },
      },
    });
    const [first, second] = mockOffers;
    mockHoldingFrame = [
      {
        ...first,
        item: { ...first.item, network: { networkId: supported } },
        catalogOffer: {},
      },
      {
        ...second,
        item: { ...second.item, network: { networkId: unsupported } },
        catalogOffer: {},
      },
    ];
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId={unsupported}
        offerKey={second.key}
        routesBeside
        networkAssets={{
          tokens: [],
          offersBySymbol: new Map(),
          heldNetworkIdsBySymbol: new Map(),
          networks: [],
          networkById: new Map(),
          stableSymbols: new Set<string>(),
          catalogAccountNetworks: new Set([supported]),
          isLoaded: false,
        }}
      />,
    );
    expect(screen.getByTestId('offer-card-b')).toBeTruthy();
    expect(screen.queryByTestId('deposit-form')).toBeNull();
    fireEvent.click(screen.getByTestId('earn-offer-switch-account'));
    expect(mockOpenAccounts).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(screen.getByTestId('deposit-form')).toBeTruthy();
    expect(screen.queryByTestId('earn-offer-switch-account')).toBeNull();
  },
);

it('limits cached candidates to networks supported by this wallet, even before the public catalog settles', () => {
  platformEnv.isDesktop = true;
  mockVisibleOffers = [];
  const [first, second] = mockOffers;
  mockHoldingFrame = [
    { ...first, catalogOffer: { disable: false } },
    {
      ...second,
      item: { ...second.item, network: { networkId: 'sol--101' } },
      catalogOffer: { disable: false },
    },
  ];
  const draw = (networks: string[]) => (
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      offerKey={first.key}
      routesBeside
      networkAssets={{
        tokens: [],
        offersBySymbol: new Map(),
        heldNetworkIdsBySymbol: new Map(),
        networks: [],
        networkById: new Map(),
        stableSymbols: new Set<string>(),
        catalogAccountNetworks: new Set(networks),
        isLoaded: false,
      }}
    />
  );
  const view = render(draw([]));
  expect(screen.queryByTestId('deposit-form')).toBeNull();
  view.rerender(draw(['evm--1']));
  expect(screen.getByTestId('offer-card-a')).toBeTruthy();
  expect(screen.queryByTestId('offer-card-b')).toBeNull();
});

it.each([
  ['same native asset', 'evm--1', '', true],
  ['another network', 'evm--8453', '', false],
  ['a token with the same symbol', 'evm--1', '0xabc', false],
] as const)(
  'keeps a native balance without a Pay with selection only for the same asset: %s',
  (_, networkId, address, expected) => {
    platformEnv.isDesktop = true;
    mockHoldingFrame = mockOffers.map((offer, index) => ({
      ...offer,
      item: {
        ...offer.item,
        symbol: 'ETH',
        network: { networkId: index ? networkId : 'evm--1' },
      },
      catalogOffer: {
        disable: false,
        token: { address: index ? address : '' },
      },
    }));
    render(<EarnOffersDeposit symbol="ETH" networkId="evm--1" offerKey="a" />);
    expect(mockBox).toBeTruthy();
    if (!mockBox) return;
    mockBox.box.current = {
      title: 'Deposit',
      nativeNetworkId: 'evm--1',
      tokenSymbol: 'ETH',
      balance: '2',
    };
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    expect(mockCurrentForm.provider).toBe('B');
    expect(mockBox.keepsToken).toBe(expected);
  },
);

it('drops the previous balance when the active account changes', () => {
  platformEnv.isDesktop = true;
  const form = () => (
    <EarnOffersDeposit symbol="USDC" networkId="evm--1" offerKey="a" />
  );
  const view = render(form());
  const previous = mockBox?.box;
  expect(previous).toBeDefined();
  if (previous)
    previous.current = { title: 'Deposit', tokenSymbol: 'USDC', balance: '2' };
  mockUseExternalActive = true;
  view.rerender(form());
  // The previous account has gone, but the next account is not ready yet.
  expect(screen.queryByTestId('deposit-form')).toBeNull();
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'indexed-b',
      },
    });
    mockSelectorStore.set(activeAccountsAtom(), {
      0: {
        ...defaultActiveAccountInfo(),
        ready: true,
        indexedAccount: {
          id: 'indexed-b',
          name: 'B',
          index: 1,
          walletId: 'wallet-b',
          idHash: 'b',
        },
      },
    });
  });
  view.rerender(form());
  expect(mockBox?.box).toBeDefined();
  expect(mockBox?.box).not.toBe(previous);
  expect(mockBox?.box.current).toBeUndefined();
});

it('uses the cached recommendation in a wide web or extension window', () => {
  platformEnv.isDesktop = false;
  mockHoldingFrame = [{ ...mockOffers[0], catalogOffer: { disable: false } }];
  render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" offerKey="a" />);
  expect(mockCurrentForm.catalogProtocol).toBe(mockOffers[0].item);
  expect(screen.queryByTestId('offer-card-b')).toBeNull();
});

it('asks for an explicit first choice when the linked desktop offer is missing', () => {
  mockVisibleOffers = [mockOffers[1]];
  const onOfferChange = jest.fn();
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
      onOfferChange={onOfferChange}
    />,
  );
  // The form's frame waits on a card: its button says so and does nothing
  const firstChoice = screen.getByTestId(
    'earn-offer-first-choice',
  ) as HTMLButtonElement;
  expect(firstChoice.textContent).toBe('defi.select_protocol');
  expect(firstChoice.disabled).toBe(true);
  expect(onOfferChange).not.toHaveBeenCalled();
  expect(mockCurrentForm.onAmountChange).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'b' }));
  expect(onOfferChange).toHaveBeenCalledWith('b');
  expect(mockCurrentForm.onAmountChange).toBeDefined();
});

// VAULT-07: a vault page's campaign link rides into the deposits, as the
// single vault's form carries it whichever protocol it switches to
it("hands a campaign link's utm to the offer forms", () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
      utm={{ utmSource: 'unitas' }}
    />,
  );
  expect(mockCurrentForm.utm).toEqual({ utmSource: 'unitas' });
  fireEvent.click(screen.getByRole('button', { name: 'b' }));
  expect(mockCurrentForm.utm).toEqual({ utmSource: 'unitas' });
});

it('switches between same-chain namesakes only on the newly verified vault and releases the previous receipt owner', () => {
  const onOfferChange = jest.fn();
  const props = {
    symbol: 'USDC',
    networkId: 'evm--1',
    offerKey: 'a',
    onOfferChange,
  };
  const pick = {
    kind: 'token' as const,
    symbol: 'USDC',
    networkId: 'evm--1',
    contractAddress: '0xaaaa',
    protocolOfferKeys: ['a'],
  };
  const view = render(<EarnOffersDeposit {...props} assetPick={pick} />);
  expect(onOfferChange.mock.calls).toEqual([['a']]);
  view.rerender(
    <EarnOffersDeposit
      {...props}
      assetPick={{
        ...pick,
        contractAddress: '0xbbbb',
        protocolOfferKeys: ['b'],
      }}
    />,
  );
  expect(onOfferChange.mock.calls).toEqual([['a'], ['b']]);
  expect(screen.getByTestId('deposit-form')).toBeTruthy();
  expect(screen.queryByText('defi.select_protocol')).toBeNull();
});

it('opens the originally requested offer if it arrives before the user chooses', () => {
  mockVisibleOffers = [mockOffers[1]];
  const onOfferChange = jest.fn();
  const props = {
    symbol: 'USDC',
    networkId: 'evm--1',
    offerKey: 'a',
    onOfferChange,
  };
  const view = render(<EarnOffersDeposit {...props} />);
  mockVisibleOffers = mockOffers;
  view.rerender(<EarnOffersDeposit {...props} />);
  expect(onOfferChange.mock.calls).toEqual([['a']]);
});

it('keeps the mounted form and receipt owner when the open offer disappears, and blocks a fresh deposit', () => {
  const onOfferChange = jest.fn();
  const options = {
    symbol: 'USDC',
    networkId: 'evm--1',
    offerKey: 'a',
    onOfferChange,
    onDeposited: mockOnDeposited,
  };
  const view = render(<EarnOffersDeposit {...options} />);
  const finish = mockCurrentForm.onDeposited;
  const form = screen.getByTestId('deposit-form');
  mockVisibleOffers = [mockOffers[1]];
  view.rerender(<EarnOffersDeposit {...options} />);
  expect(screen.getByTestId('deposit-form')).toBe(form);
  expect(mockCurrentForm.footerActionOverride).toEqual(
    expect.objectContaining({ disabled: true, allowStatusQuery: true }),
  );
  expect(mockCurrentForm.footerActionOverride).toMatchObject({
    isCatalogOfferUnavailable: false,
  });
  expect(onOfferChange.mock.calls).toEqual([['a']]);
  act(() => finish?.('2'));
  expect(mockOnDeposited).toHaveBeenCalledWith(
    '2',
    expect.objectContaining({ target: 'A Alpha' }),
    expect.any(Function),
  );
  mockVisibleOffers = [];
  view.rerender(<EarnOffersDeposit {...options} />);
  expect(screen.getByTestId('deposit-form')).toBe(form);
  expect(mockCurrentForm.footerActionOverride?.disabled).toBe(true);
  mockVisibleOffers = mockOffers;
  view.rerender(<EarnOffersDeposit {...options} />);
  expect(mockCurrentForm.footerActionOverride).toBeUndefined();
  expect(onOfferChange.mock.calls).toEqual([['a']]);
});

it('invalidates a captured selector when only the external account selection changes', () => {
  const externalId = 'external--wc--test--evm';
  const dbAccount = {
    id: externalId,
    name: 'External',
    type: undefined,
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address: '',
    addresses: {},
    connectedAddresses: { evm: '0xaaa,0xbbb' },
    selectedAddress: { evm: 0 },
    connectionInfoRaw: undefined,
  };
  const active = {
    ...defaultActiveAccountInfo(),
    ready: true,
    dbAccount,
  };
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: externalId,
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), { 0: active });
  const view = renderHook(() => useEarnSelectorRevision());
  const previous = view.result.current.isCurrent;
  expect(previous()).toBe(true);
  act(() => {
    mockSelectorStore.set(activeAccountsAtom(), {
      0: {
        ...active,
        dbAccount: { ...dbAccount, name: 'Renamed' },
      },
    });
    expect(previous()).toBe(true);
    mockSelectorStore.set(activeAccountsAtom(), {
      0: {
        ...active,
        dbAccount: { ...dbAccount, selectedAddress: { evm: 1 } },
      },
    });
    expect(previous()).toBe(false);
    mockSelectorStore.set(activeAccountsAtom(), { 0: active });
    expect(previous()).toBe(false);
  });
  expect(view.result.current.isCurrent()).toBe(true);
});

it('keeps amount and pay token with the external wallet address that owns them', () => {
  const externalId = 'external--wc--test--evm';
  const addresses = [
    '0x1111111111111111111111111111111111111111',
    '0x2222222222222222222222222222222222222222',
  ] as const;
  const externalActive = (selectedIndex: 0 | 1) => {
    const address = addresses[selectedIndex];
    const dbAccount = {
      id: externalId,
      name: 'External',
      type: undefined,
      path: '',
      coinType: '60',
      impl: 'evm',
      pub: '',
      address: '',
      addresses: {},
      connectedAddresses: { evm: addresses.join(',') },
      selectedAddress: { evm: selectedIndex },
      connectionInfoRaw: undefined,
    };
    return {
      ...defaultActiveAccountInfo(),
      ready: true,
      isOthersWallet: true,
      wallet: {
        id: 'external',
        name: 'External',
        type: 'external' as const,
        backuped: true,
        accounts: [externalId],
        nextIds: {},
        walletNo: 0,
      },
      dbAccount,
      account: {
        ...dbAccount,
        address,
        addressDetail: {
          isValid: true,
          networkId: 'evm--1',
          address,
          baseAddress: address,
          normalizedAddress: address,
          displayAddress: address,
          allowEmptyAddress: false,
        },
      },
    };
  };
  function SelectorAlignment() {
    const { isAligned } = useEarnSelectorRevision();
    return <span data-testid="selector-aligned">{String(isAligned)}</span>;
  }
  const selected = {
    ...defaultSelectedAccount(),
    walletId: 'external',
    othersWalletAccountId: externalId,
  };
  mockUseExternalActive = true;
  mockSelectorStore.set(selectedAccountsAtom(), { 0: selected });
  mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(0) });
  mockExternalOwnerToken = 'owner-a';
  const tree = (
    <>
      <SelectorAlignment />
      <EarnOffersDeposit symbol="USDC" networkId="evm--1" />
    </>
  );
  const view = render(tree);
  expect(screen.getByTestId('selector-aligned').textContent).toBe('true');
  act(() => {
    mockCurrentForm.onAmountChange?.('2');
    mockCurrentForm.payWith?.onSelectedKeyChange?.('token-a');
  });
  const oldAmountChange = mockCurrentForm.onAmountChange;
  const oldPayKeyChange = mockCurrentForm.payWith?.onSelectedKeyChange;
  fireEvent.click(screen.getByRole('button', { name: 'b' }));
  expect(mockCurrentForm.initialAmount).toBe('2');
  expect(mockCurrentForm.payWith?.selectedKey).toBe('token-a');
  act(() => {
    mockExternalOwnerToken = 'owner-b';
    mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(1) });
  });
  view.rerender(tree);
  expect(screen.getByTestId('selector-aligned').textContent).toBe('true');
  expect(mockCurrentForm.initialAmount).toBeUndefined();
  expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
  act(() => {
    mockExternalOwnerToken = 'owner-a';
    mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(0) });
  });
  view.rerender(tree);
  expect(screen.getByTestId('selector-aligned').textContent).toBe('true');
  expect(mockCurrentForm.initialAmount).toBe('2');
  expect(mockCurrentForm.payWith?.selectedKey).toBe('token-a');
  act(() => {
    oldAmountChange?.('9');
    oldPayKeyChange?.('stale-token');
    mockExternalOwnerToken = 'owner-b';
    mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(1) });
  });
  view.rerender(tree);
  expect(mockCurrentForm.initialAmount).toBeUndefined();
  expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
  act(() => {
    mockExternalOwnerToken = 'owner-a';
    mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(0) });
  });
  view.rerender(tree);
  expect(mockCurrentForm.initialAmount).toBe('2');
  expect(mockCurrentForm.payWith?.selectedKey).toBe('token-a');
});

it.each([false, true])(
  'carries the legacy deposit route from details only on platforms that can enter a wide layout (native=%s)',
  async (native) => {
    platformEnv.isNative = native;
    const onLeaveForDetails = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        onLeaveForDetails={onLeaveForDetails}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    });
    expect(onLeaveForDetails).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        offerKey: 'a',
        depositRoute: native
          ? undefined
          : JSON.stringify(['protocol', 'evm--1', 'usdc', 'a', '0xa']),
      }),
    );
  },
);

it.each(['vault', 'market', 'reserve'])(
  'ignores a catalog ID collision with a legacy %s key on first mount',
  (target) => {
    const key = target === 'vault' ? 'evm--1-A-0xA' : 'aave:evm--1:0x34:0x12';
    const candidate = (
      matches: boolean,
    ): NonNullable<typeof mockHoldingFrame>[number] => {
      const base = {
        key: matches ? 'new-id' : key,
        apr: 5,
        catalogOffer: { disable: false },
      };
      return target === 'vault'
        ? { ...mockOffers[matches ? 0 : 1], ...base }
        : {
            ...base,
            kind: 'lending',
            isFixedRate: false,
            offer: {
              symbol: 'USDC',
              reserveAddress:
                !matches && target === 'reserve' ? '0x99' : '0x12',
              market: {
                networkId: 'evm--1',
                provider: 'aave',
                marketAddress:
                  !matches && target === 'market' ? '0x99' : '0x34',
              },
            },
          };
    };
    mockVisibleOffers = [candidate(false), candidate(true)];
    const onOfferChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey={key}
        onOfferChange={onOfferChange}
      />,
    );
    expect(onOfferChange.mock.calls).toEqual([['new-id']]);
  },
);

it.each([true, false])(
  'checks an explicit route on first narrow mount with an implicit token symbol (same vault=%s)',
  (sameVault) => {
    mockIsPhoneSheet = true;
    const target = mockOffers[sameVault ? 0 : 1];
    mockVisibleOffers = [
      { ...target, key: 'reused', item: { ...target.item, symbol: '' } },
    ];
    const onOfferChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="reused"
        depositRoute={JSON.stringify([
          'protocol',
          'evm--1',
          'usdc',
          'a',
          '0xa',
        ])}
        onOfferChange={onOfferChange}
      />,
    );
    expect(onOfferChange.mock.calls).toEqual(sameVault ? [['reused']] : []);
  },
);

it('does not mount a substituted case-sensitive vault when the legacy target is missing', () => {
  const key = 'sol--101-A-Vault';
  const [first] = mockOffers;
  mockVisibleOffers = [
    {
      ...first,
      key,
      catalogOffer: { disable: false },
      item: {
        ...first.item,
        network: { networkId: 'sol--101' },
        provider: { ...first.item.provider, vault: 'vault' },
      },
    },
  ];
  const onOfferChange = jest.fn();
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="sol--101"
      offerKey={key}
      onOfferChange={onOfferChange}
    />,
  );
  expect(onOfferChange).not.toHaveBeenCalled();
  expect(screen.queryByTestId('deposit-form')).toBeNull();
});

it('forwards the verified external owner with a draft opened in protocol details', async () => {
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: 'external--wc--test--0',
    },
  });
  mockExternalOwnerToken = 'owner-a';
  render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
  act(() => {
    mockCurrentForm.onAmountChange?.('2');
    mockCurrentForm.payWith?.onSelectedKeyChange?.('token-a');
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockPushProtocolDetails).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      amount: '2',
      payKey: 'token-a',
      draftOwner: { accountId: 'external--wc--test--0', ownerToken: 'owner-a' },
    }),
  );
});

it('keeps the wide placeholders and hides account data until ownership is verified', () => {
  mockColumns = true;
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: 'external--wc--test--0',
    },
  });
  const form = () => (
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
    />
  );
  const view = render(form());
  expect(screen.getByTestId('earn-modal-pending')).toBeTruthy();
  expect(screen.queryByTestId('deposit-form')).toBeNull();
  mockColumns = false;
  view.rerender(form());
  expect(screen.queryByTestId('earn-modal-pending')).toBeNull();
  mockColumns = true;
  mockExternalOwnerToken = 'owner-a';
  view.rerender(form());
  expect(screen.queryByTestId('earn-modal-pending')).toBeNull();
  expect(screen.getByTestId('deposit-form')).toBeTruthy();
});

it('keeps the entered amount but drops the previous protocol estimate in columns', () => {
  mockColumns = true;
  render(
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
    />,
  );
  act(() => mockCurrentForm.onAmountChange?.('2'));
  const previous = mockCarry;
  if (previous)
    previous.current = {
      label: 'annual earnings',
      values: [{ main: '1 USDC' }],
    };
  fireEvent.click(screen.getByRole('button', { name: mockOffers[1].key }));
  expect(mockCurrentForm.initialAmount).toBe('2');
  expect(mockCarry).not.toBe(previous);
  expect(mockCarry?.current).toBeUndefined();
});

it('ignores a hidden form amount callback while its external owner is being revalidated', async () => {
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: 'external--wc--test--0',
    },
  });
  mockExternalOwnerToken = 'owner-a';
  const options = {
    symbol: 'USDC',
    networkId: 'evm--1',
    offerKey: 'a',
    networkAssets: {
      tokens: [],
      offersBySymbol: new Map(),
      heldNetworkIdsBySymbol: new Map(),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set<string>(),
      isLoaded: false,
    },
  };
  const view = render(<EarnOffersDeposit {...options} />);
  act(() => {
    mockCurrentForm.onAmountChange?.('2');
    mockCurrentForm.payWith?.onSelectedKeyChange?.('token-a');
    mockCurrentForm.payWith?.onTokenChange?.({
      symbol: 'USDC',
      networkId: 'evm--1',
      isPicked: true,
    });
  });
  const previousOnAmountChange = mockCurrentForm.onAmountChange;
  const previousOnPayKeyChange = mockCurrentForm.payWith?.onSelectedKeyChange;
  const previousOnTokenChange = mockCurrentForm.payWith?.onTokenChange;
  act(() => {
    mockExternalOwnerToken = undefined;
    mockSelectorStore.set(activeAccountEpochAtom(), { 0: 2 });
  });
  view.rerender(<EarnOffersDeposit {...options} />);
  act(() => {
    previousOnAmountChange?.('999');
    previousOnPayKeyChange?.('token-stale');
    previousOnTokenChange?.({
      symbol: 'ETH',
      networkId: 'evm--1',
      isPicked: true,
    });
  });
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnOffersDeposit {...options} />);
  act(() => {
    previousOnAmountChange?.('888');
    previousOnPayKeyChange?.('token-late');
    previousOnTokenChange?.({
      symbol: 'ETH',
      networkId: 'evm--1',
      isPicked: true,
    });
  });
  expect(
    screen.getByTestId('offer-card-a').getAttribute('data-pay-route'),
  ).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockPushProtocolDetails).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ amount: '2', payKey: 'token-a' }),
  );
  mockPushProtocolDetails.mockClear();
  act(() => {
    mockCurrentForm.onAmountChange?.('3');
    mockCurrentForm.payWith?.onSelectedKeyChange?.('token-b');
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockPushProtocolDetails).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ amount: '3', payKey: 'token-b' }),
  );
  act(() => {
    mockCurrentForm.payWith?.onTokenChange?.({
      symbol: 'ETH',
      networkId: 'evm--1',
      isPicked: true,
    });
  });
  expect(
    screen.getByTestId('offer-card-a').getAttribute('data-pay-route'),
  ).toBe('swap');
});

it.each([
  ['Unitas', 'USDC', 'evm--1', null, null],
  ['Unitas', 'USDT', 'evm--1', 'swap', 'swap'],
  ['Unitas', 'USDC', 'evm--56', 'bridge', 'bridge'],
  ['Unitas', 'USDT', 'evm--56', 'bridge', 'bridge'],
  ['USDai', 'USDC', 'evm--42161', 'swap', 'bridge'],
  ['USDai', 'USDT', 'evm--42161', null, 'bridge'],
  ['USDai', 'USDC', 'evm--1', null, null],
  // OK-68935: a market's form (Pendle) takes no Pay with, so nothing comes
  // before its deposit, wherever the token is paid from
  ['Pendle', 'USDC', 'evm--56', null, 'bridge'],
  ['Pendle', 'USDT', 'evm--1', null, 'swap'],
] as const)(
  'only labels available desktop funding routes for %s with %s on %s',
  (provider, symbol, networkId, firstRoute, expectedRoute) => {
    const [first, second] = mockOffers;
    mockVisibleOffers = [
      {
        ...first,
        item: {
          ...first.item,
          ...(provider === 'USDai'
            ? { symbol: 'USDai', network: { networkId: 'evm--42161' } }
            : {}),
          provider: { ...first.item.provider, name: provider },
        },
      },
      second,
    ];
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="a"
        networkAssets={{
          tokens: [],
          offersBySymbol: new Map(),
          heldNetworkIdsBySymbol: new Map(),
          networks: [],
          networkById: new Map(),
          stableSymbols: new Set(),
          isLoaded: false,
        }}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol,
        networkId,
        isPicked: true,
      });
    });
    // Unitas runs the deposit itself, and a bridge or a swap still comes
    // first, a step of its own (12-10)
    expect(
      screen.getByTestId('offer-card-a').getAttribute('data-pay-route'),
    ).toBe(firstRoute);
    expect(
      screen.getByTestId('offer-card-b').getAttribute('data-pay-route'),
    ).toBe(expectedRoute);
  },
);

// OK-69219: a withdrawal's channel by its name alone; the rate and TVL are
// what picks a deposit
it('names a channel without its rate and TVL where the rate is not shown', () => {
  mockOfferRowProps = {
    name: 'Everstake',
    aprElement: <span>5.95% APR</span>,
    tvlText: '$433.40M',
  };
  const offer = mockOffers[0] as unknown as IEarnDesktopHoldOffer;
  const view = render(<EarnOfferRow offer={offer} />);
  expect(screen.getByTestId('earn-offer-switch').textContent).toBe(
    'Everstake5.95% APRTVL $433.40M',
  );
  view.rerender(<EarnOfferRow offer={offer} showRate={false} />);
  expect(screen.getByTestId('earn-offer-switch').textContent).toBe('Everstake');
});

it('drops old receipt callbacks synchronously when selection changes away and back', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  const old = mockCurrentForm.onDeposited;
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'indexed-b',
      },
    });
    old?.('1', { amount: '1', symbol: 'USDC' });
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-a',
        indexedAccountId: 'indexed-a',
      },
    });
    old?.('1', { amount: '1', symbol: 'USDC' });
  });
  expect(mockOnDeposited).not.toHaveBeenCalled();
});

it('accepts a current receipt after StrictMode subscription replay', () => {
  render(
    <StrictMode>
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        onDeposited={mockOnDeposited}
      />
    </StrictMode>,
  );
  act(() =>
    mockCurrentForm.onDeposited?.('1', { amount: '1', symbol: 'USDC' }),
  );
  expect(mockOnDeposited).toHaveBeenCalledTimes(1);
});

it('drops the old receipt after another offer has committed', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  const submitted = mockCurrentForm.onDeposited;
  expect(submitted).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'b' }));
  act(() => submitted?.('1', { amount: '1', symbol: 'USDC' }));
  expect(mockOnDeposited).not.toHaveBeenCalled();
});

it('keeps the submitted offer if its callback runs before a new offer commits', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  const old = mockCurrentForm.onDeposited;
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    old?.('1', { amount: '1', symbol: 'USDC' });
  });
  expect(mockOnDeposited).toHaveBeenCalledWith(
    '1',
    expect.objectContaining({ target: 'A Alpha', targetLogoURI: 'a.png' }),
    expect.any(Function),
  );
});

it('invalidates the captured receipt guard before a delayed view is shown', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  act(() => mockCurrentForm.onDeposited?.('1', { symbol: 'USDC' }));
  const receiptGuard = mockOnDeposited.mock.calls[0]?.[2];
  expect(receiptGuard?.()).toBe(true);
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'indexed-b',
      },
    });
    expect(receiptGuard?.()).toBe(false);
  });
});

// Web and the extension used to report a completion without an amount as a
// deposit of the typed amount, with no receipt guard. Every platform now
// keeps Electron's rule (the other cases here run as web); native too. Native
// forms capture no submission estimate, so the receipt there keeps the
// figure the form carried
it('keeps the receipt rules and the carried outcome on native', () => {
  platformEnv.isNative = true;
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  act(() => mockCurrentForm.onAmountChange?.('2'));
  act(() => mockCurrentForm.onDeposited?.());
  expect(mockOnDeposited).not.toHaveBeenCalled();
  const carried = { label: 'annual earnings', values: [{ main: '0.1 USDC' }] };
  expect(mockCarry).not.toBeNull();
  act(() => {
    if (mockCarry) mockCarry.current = carried;
  });
  act(() => mockCurrentForm.onDeposited?.('1', { symbol: 'USDC' }));
  expect(mockOnDeposited).toHaveBeenCalledWith(
    '1',
    expect.objectContaining({ amount: '1', outcome: carried }),
    expect.any(Function),
  );
});

it('does not report an activation as a deposit using the typed amount', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  act(() => mockCurrentForm.onAmountChange?.('2'));
  act(() => mockCurrentForm.onDeposited?.());
  expect(mockOnDeposited).not.toHaveBeenCalled();
});

it('does not use a later form estimate as the desktop submitted amount outcome', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  const submitted = mockCurrentForm.onDeposited;
  act(() => {
    mockCurrentForm.onAmountChange?.('2');
    if (mockCarry)
      mockCarry.current = {
        label: 'a year',
        values: [{ main: 'new estimate' }],
      };
    submitted?.('1', { amount: '1', symbol: 'USDC' });
  });
  expect(mockOnDeposited).toHaveBeenCalledWith(
    '1',
    expect.objectContaining({ amount: '1', outcome: undefined }),
    expect.any(Function),
  );
});

it('uses the submission estimate after a newer amount has rendered', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  const outcome = { label: 'annual earnings', values: [{ main: '0.05 USDC' }] };
  const submitted = mockCurrentForm.onDeposited;
  act(() => {
    mockCurrentForm.onAmountChange?.('2');
    if (mockCarry)
      mockCarry.current = {
        label: 'annual earnings',
        values: [{ main: '0.1 USDC' }],
      };
    submitted?.('1', { amount: '1', symbol: 'USDC', receiptOutcome: outcome });
  });
  expect(mockOnDeposited).toHaveBeenCalledWith(
    '1',
    expect.objectContaining({ amount: '1', outcome }),
    expect.any(Function),
  );
});

it('restores a details draft only for its verified external owner', () => {
  const externalId = 'external--wc--test--0';
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: externalId,
    },
  });
  mockExternalOwnerToken = 'owner-b';
  const props = {
    symbol: 'USDC',
    networkId: 'evm--1',
    amount: '2',
    startPayKey: 'token-a',
    draftOwner: { accountId: externalId, ownerToken: 'owner-a' },
  };
  const view = render(<EarnOffersDeposit {...props} />);
  expect(mockCurrentForm.initialAmount).toBeUndefined();
  expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnOffersDeposit {...props} />);
  expect(mockCurrentForm.initialAmount).toBe('2');
  expect(mockCurrentForm.payWith?.selectedKey).toBe('token-a');
});

describe('the window while its form works (EARN-01, EARN-07, EARN-09, EARN-12, EARN-21, EARN-26)', () => {
  const stableAssets = (
    heldNetworkIds: string[] = [],
    offers = [mockOffers[0]],
  ): IEarnNetworkAssets =>
    ({
      tokens: [
        // Both in the server's Earn catalog: the home's list has their rows
        {
          symbol: 'USDC',
          type: 'stable',
          rate: 4,
          logoURI: 'usdc.png',
          isListed: true,
        },
        {
          symbol: 'USDT',
          type: 'stable',
          rate: 6,
          logoURI: 'usdt.png',
          isListed: true,
        },
      ],
      offersBySymbol: new Map([['usdc', offers]]),
      heldNetworkIdsBySymbol: new Map([['usdc', heldNetworkIds]]),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['usdc', 'usdt']),
      isLoaded: true,
    }) as unknown as IEarnNetworkAssets;

  it.each(['USDT', 'USDC'])(
    'restores only a compatible %s draft after picking USD.AI and switching HD accounts',
    (currency) => {
      mockUseExternalActive = true;
      platformEnv.isDesktop = true;
      mockColumns = true;
      const networkId = 'evm--42161';
      const regular = {
        ...mockOffers[0],
        item: {
          symbol: 'USDC',
          network: { networkId },
          provider: { name: 'Morpho', vaultName: 'Morpho USDC', vault: '0xa' },
        },
      };
      const strategy = {
        ...mockOffers[1],
        strategyKind: 'usdai-usdc',
        item: {
          symbol: 'USDai',
          network: { networkId },
          provider: { name: 'usdai', vaultName: 'Staked USDai', vault: '0xb' },
        },
      };
      const assets = stableAssets([], [regular, strategy]);
      assets.heldNetworkIdsBySymbol.set(currency.toLowerCase(), [networkId]);
      const draw = () => (
        <EarnOffersDeposit
          routesBeside
          symbol="USDC"
          networkId={networkId}
          networkAssets={assets}
          offerKey={regular.key}
        />
      );
      selectHdAccount('A');
      const view = render(draw());
      act(() => {
        mockCurrentForm.payWith?.onTokenChange?.({
          symbol: currency,
          networkId,
          isPicked: false,
        });
        mockCurrentForm.onAmountChange?.('5');
      });
      expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe(currency);
      fireEvent.click(screen.getByRole('button', { name: strategy.key }));
      expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
      const expected = currency === 'USDC' ? '5' : '';
      expect(mockCurrentForm.initialAmount ?? '').toBe(expected);
      act(() => selectHdAccount('B'));
      view.rerender(draw());
      expect(mockCurrentForm.initialAmount).toBeUndefined();
      act(() => selectHdAccount('A'));
      view.rerender(draw());
      expect(mockCurrentForm.provider).toBe('Morpho');
      expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
      expect(mockCurrentForm.initialAmount ?? '').toBe(expected);
    },
  );

  it.each([
    ['ETH', 'usdc|a'],
    ['USDC', 'usdc|b'],
  ])(
    'switches from a manual %s pick to %s in stablecoins',
    (symbol, expected) => {
      platformEnv.isDesktop = true;
      const catalog = mockOffers.map((offer) => ({
        ...offer,
        catalogOffer: { disable: false },
      }));
      mockHoldingFrame = catalog.map((offer) => ({
        ...offer,
        item: { ...offer.item, symbol },
      }));
      const assets = stableAssets([], catalog);
      assets.tokens.push({ ...assets.tokens[0], symbol: 'ETH', type: 'eth' });
      const onOfferChange = jest.fn();
      const draw = (compare: boolean) => (
        <EarnOffersDeposit
          symbol={symbol}
          networkId="evm--1"
          offerKey="a"
          networkAssets={assets}
          assetPick={
            compare
              ? { kind: 'class', assetClass: 'stable' }
              : { kind: 'token', symbol }
          }
          onOfferChange={onOfferChange}
        />
      );
      const view = render(draw(false));
      fireEvent.click(screen.getByRole('button', { name: 'b' }));
      expect(onOfferChange).toHaveBeenLastCalledWith('b');
      view.rerender(draw(true));
      expect(screen.queryByTestId('earn-offer-first-choice')).toBeNull();
      expect(onOfferChange).toHaveBeenLastCalledWith(expected);
    },
  );

  it("ends one token's offers on its whole kind, under an offer alone too", () => {
    const onCompareClass = jest.fn();
    const onAssetPickChange = jest.fn();
    const draw = () => (
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        networkAssets={stableAssets()}
        onCompareClass={onCompareClass}
        onAssetPickChange={onAssetPickChange}
      />
    );
    const view = render(draw());
    const hint = screen.getByTestId('earn-offer-class-hint');
    // Every token of the kind, at the best rate any pays
    expect(hint.textContent).toContain('compare stable');
    expect(hint.textContent).toContain('earn_offer_up_to_rate__title');
    // A card's hover no longer previews another offer's result
    expect(
      screen.getByTestId('offer-card-a').getAttribute('data-previews'),
    ).toBeNull();
    // The desktop design opens the home's list of the kind
    fireEvent.click(hint);
    expect(onCompareClass).toHaveBeenCalledWith('stable');
    expect(onAssetPickChange).not.toHaveBeenCalled();
    view.unmount();
    // The phone compares it in place until its Offers page
    platformEnv.isNative = true;
    render(draw());
    fireEvent.click(screen.getByTestId('earn-offer-class-hint'));
    expect(onAssetPickChange).toHaveBeenCalledWith({
      kind: 'class',
      assetClass: 'stable',
      networkId: undefined,
    });
    expect(onCompareClass).toHaveBeenCalledTimes(1);
  });

  it("hands the phone's Offers page the row comparing the kind (P412, P466)", () => {
    mockIsPhoneSheet = true;
    platformEnv.isNative = true;
    const onCompareClass = jest.fn();
    const onAssetPickChange = jest.fn();
    const draw = () => (
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        networkAssets={stableAssets()}
        onCompareClass={onCompareClass}
        onAssetPickChange={onAssetPickChange}
      />
    );
    const view = render(draw());
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    const { sheetId } = mockPush.mock.calls[0][1] as { sheetId: string };
    // Today's phone home lists no kind: the form compares it in place
    const inPlace = readEarnOffersSheet(sheetId)?.compareClass;
    expect(inPlace).toMatchObject({
      assetClass: 'stable',
      rate: 6,
      logos: ['usdt.png', 'usdc.png'],
      opensHome: false,
    });
    act(() => inPlace?.onPress());
    expect(onAssetPickChange).toHaveBeenCalledWith({
      kind: 'class',
      assetClass: 'stable',
      networkId: undefined,
    });
    expect(onCompareClass).not.toHaveBeenCalled();
    view.unmount();
    // The phone design's home lists the kind itself
    mockIsPhoneHome = true;
    render(draw());
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    const { sheetId: homeSheetId } = mockPush.mock.calls[1][1] as {
      sheetId: string;
    };
    const toHome = readEarnOffersSheet(homeSheetId)?.compareClass;
    expect(toHome?.opensHome).toBe(true);
    act(() => toHome?.onPress());
    expect(onCompareClass).toHaveBeenCalledWith('stable');
    expect(onAssetPickChange).toHaveBeenCalledTimes(1);
  });

  it('holds the cards, the kind and the details still while the form runs', async () => {
    const onOfferChange = jest.fn();
    const onRunningChange = jest.fn();
    const onCompareClass = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="a"
        networkAssets={stableAssets([], mockOffers)}
        onOfferChange={onOfferChange}
        onRunningChange={onRunningChange}
        onCompareClass={onCompareClass}
      />,
    );
    expect(mockBeginRunning).toBeDefined();
    // The open offer is reported as it mounts
    onOfferChange.mockClear();
    let end: (() => void) | undefined;
    act(() => {
      end = mockBeginRunning?.();
    });
    expect(onRunningChange).toHaveBeenLastCalledWith(true);
    expect(
      screen.getByTestId('offer-card-b').getAttribute('data-disabled'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    expect(onOfferChange).not.toHaveBeenCalled();
    const hint = screen.getByTestId('earn-offer-class-hint');
    expect(hint.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(hint);
    expect(onCompareClass).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
      await Promise.resolve();
    });
    expect(mockPushProtocolDetails).not.toHaveBeenCalled();
    act(() => end?.());
    expect(onRunningChange).toHaveBeenLastCalledWith(false);
    expect(
      screen.getByTestId('offer-card-b').getAttribute('data-disabled'),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    expect(onOfferChange).toHaveBeenCalledWith('b');
  });

  it("pays on the card's own network where the token is held there", () => {
    const view = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        networkAssets={stableAssets(['evm--8453', 'evm--1'], mockOffers)}
      />,
    );
    // More of it on Base, but some on the card's network: no bridge first
    expect(
      screen.getByTestId('offer-card-a').getAttribute('data-pay-route'),
    ).toBeNull();
    view.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        networkAssets={stableAssets(['evm--8453'], mockOffers)}
      />,
    );
    expect(
      screen.getByTestId('offer-card-a').getAttribute('data-pay-route'),
    ).toBe('bridge');
  });

  it('leaves Pay with where it is as an external wallet types', () => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'external',
        othersWalletAccountId: 'external--wc--test--0',
      },
    });
    mockExternalOwnerToken = 'owner-a';
    const view = render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    expect(mockCurrentForm.payWith?.preferDepositToken).toBe(false);
    act(() => {
      mockCurrentForm.onAmountChange?.('2');
    });
    // The draft follows the typing, which never moves Pay with
    view.rerender(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    expect(mockCurrentForm.payWith?.preferDepositToken).toBe(false);
  });

  it('starts Pay with on the deposit token for an amount the window opens with', () => {
    render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" amount="5" />);
    expect(mockCurrentForm.payWith?.preferDepositToken).toBe(true);
    expect(mockCurrentForm.initialAmount).toBe('5');
  });

  it("reads a market on another network ahead with that network's account", async () => {
    const { warmEarnDepositFormData } = jest.requireMock<{
      warmEarnDepositFormData: jest.Mock;
    }>('./warmEarnDepositFormData');
    warmEarnDepositFormData.mockClear();
    const proxy = jest.requireMock<{
      default: { serviceStaking?: { getEarnAccount: jest.Mock } };
    }>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default;
    const getEarnAccount = jest
      .fn()
      .mockResolvedValueOnce({
        account: { id: 'base-account', indexedAccountId: 'indexed-a' },
      })
      .mockResolvedValueOnce(undefined);
    proxy.serviceStaking = { getEarnAccount };
    const market = {
      kind: 'lending',
      key: 'market',
      apr: 3,
      isFixedRate: false,
      offer: {
        symbol: 'USDC',
        reserveAddress: '0xreserve',
        logoURI: 'usdc.png',
        market: {
          networkId: 'evm--8453',
          provider: 'aave',
          marketAddress: '0xmarket',
        },
      },
    } as unknown as IEarnDesktopHoldOffer;
    const { result } = renderHook(() =>
      useWarmOfferForm({ networkId: 'evm--1', symbol: 'USDC' }),
    );
    await act(async () => {
      result.current(market);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getEarnAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--8453',
        indexedAccountId: 'indexed-a',
      }),
    );
    expect(warmEarnDepositFormData).toHaveBeenCalledTimes(1);
    expect(warmEarnDepositFormData).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--8453',
        accountId: 'base-account',
        marketAddress: '0xmarket',
      }),
    );
    // No account there: nothing read under params the form never uses
    await act(async () => {
      result.current(market);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(warmEarnDepositFormData).toHaveBeenCalledTimes(1);
    delete proxy.serviceStaking;
  });
});

// SIMPLIFY §6: the window once kept the card picked last as the one shown
// while the form had moved to another token's best offer, and the form
// stayed dimmed with its confirm held once the token came back. Nothing but
// the open offer decides the form now
it('opens the best offer, free to confirm, after the token changes away and back (SIMP-6)', () => {
  const onOfferChange = jest.fn();
  const view = render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onOfferChange={onOfferChange}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'b' }));
  expect(onOfferChange).toHaveBeenLastCalledWith('b');
  view.rerender(
    <EarnOffersDeposit
      symbol="USDT"
      networkId="evm--1"
      onOfferChange={onOfferChange}
    />,
  );
  view.rerender(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onOfferChange={onOfferChange}
    />,
  );
  expect(onOfferChange).toHaveBeenLastCalledWith('a');
  expect(screen.getByTestId('deposit-form')).toBeTruthy();
  expect(mockCurrentForm.footerActionOverride).toBeUndefined();
  expect(
    screen.getByTestId('offer-card-a').getAttribute('data-disabled'),
  ).toBeNull();
  expect(
    screen.getByTestId('offer-card-b').getAttribute('data-disabled'),
  ).toBeNull();
  // A pick goes straight to the form, as before the round trip
  fireEvent.click(screen.getByRole('button', { name: 'b' }));
  expect(onOfferChange).toHaveBeenLastCalledWith('b');
});

it('names the protocol the deposit went to, for My portfolio to scroll to', () => {
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  act(() =>
    mockCurrentForm.onDeposited?.('1', { amount: '1', symbol: 'USDC' }),
  );
  expect(mockOnDeposited).toHaveBeenCalledTimes(1);
  expect(mockOnDeposited.mock.calls[0][1].provider).toBe('A');
});

describe('a vault the offers no longer list (VAULT-07)', () => {
  it.each(['missing', 'disabled', 'disabled by key', 'mismatched'] as const)(
    'handles a legacy vault carried into a wide window when the target is %s',
    (state) => {
      const [first, other] = mockOffers;
      mockVisibleOffers = [
        { ...other, catalogOffer: { disable: false } },
        ...(state.startsWith('disabled')
          ? [{ ...first, catalogOffer: { disable: true } }]
          : []),
      ];
      const onOfferMissing = jest.fn();
      render(
        <EarnOffersDeposit
          symbol="USDC"
          networkId="evm--1"
          offerKey="evm--1-A-0xA"
          depositRoute={
            state === 'disabled by key'
              ? undefined
              : JSON.stringify([
                  'protocol',
                  'evm--1',
                  'usdc',
                  'a',
                  state === 'mismatched' ? '0xc' : '0xa',
                ])
          }
          onOfferMissing={onOfferMissing}
        />,
      );
      if (state === 'missing') {
        expect(onOfferMissing).toHaveBeenCalledWith({
          networkId: 'evm--1',
          provider: 'A',
          vault: '0xA',
        });
        expect(screen.queryByTestId('earn-offer-first-choice')).toBeNull();
      } else {
        expect(onOfferMissing).not.toHaveBeenCalled();
        expect(screen.getByTestId('earn-offer-first-choice')).toBeTruthy();
      }
      expect(mockCurrentForm.onAmountChange).toBeUndefined();
    },
  );

  it("hands the window to that vault's own form, never another vault's", () => {
    mockVisibleOffers = [mockOffers[1]];
    const onOfferMissing = jest.fn();
    const onOfferChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="evm--1-C-0xc"
        onOfferChange={onOfferChange}
        onOfferMissing={onOfferMissing}
      />,
    );
    expect(onOfferMissing).toHaveBeenCalledTimes(1);
    expect(onOfferMissing).toHaveBeenCalledWith({
      networkId: 'evm--1',
      provider: 'C',
      vault: '0xc',
    });
    expect(screen.queryByTestId('earn-offer-first-choice')).toBeNull();
    expect(screen.queryByTestId('offer-card-b')).toBeNull();
    expect(mockCurrentForm.onAmountChange).toBeUndefined();
    expect(onOfferChange).not.toHaveBeenCalled();
  });

  it("keeps the first choice for a market's key, which names no vault", () => {
    mockVisibleOffers = [mockOffers[1]];
    const onOfferMissing = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="0xmarket:0xreserve"
        onOfferMissing={onOfferMissing}
      />,
    );
    expect(onOfferMissing).not.toHaveBeenCalled();
    expect(screen.getByTestId('earn-offer-first-choice')).toBeTruthy();
  });
});

describe("the phone design's panel (P410, P412, P490, P491)", () => {
  beforeEach(() => {
    mockIsPhoneSheet = true;
  });

  it('shows the open offer as one card that opens the Offers page, and takes the pick made there', () => {
    const onOfferChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        onOfferChange={onOfferChange}
      />,
    );
    expect(screen.getByTestId('offer-card-a').getAttribute('data-opens')).toBe(
      'true',
    );
    expect(screen.queryByTestId('offer-card-b')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(mockPush).toHaveBeenCalledWith(EModalStakingRoutes.EarnOffers, {
      sheetId: expect.any(String),
    });
    const { sheetId } = mockPush.mock.calls[0][1] as { sheetId: string };
    const sheet = readEarnOffersSheet(sheetId);
    expect(sheet?.offers.map((offer) => offer.key)).toEqual(['a', 'b']);
    expect(sheet?.selectedKey).toBe('a');
    act(() => {
      sheet?.onSelect(mockOffers[1] as unknown as IEarnDesktopHoldOffer);
    });
    expect(onOfferChange).toHaveBeenCalledWith('b');
    expect(screen.getByTestId('offer-card-b')).toBeTruthy();
    expect(readEarnOffersSheet(sheetId)?.selectedKey).toBe('b');
  });

  it('withdraws the Offers page once the form is gone', () => {
    const view = render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    const { sheetId } = mockPush.mock.calls[0][1] as { sheetId: string };
    expect(readEarnOffersSheet(sheetId)).toBeDefined();
    view.unmount();
    expect(readEarnOffersSheet(sheetId)).toBeUndefined();
  });

  it('closes the Offers page once the window takes the desktop design', () => {
    const view = render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    const { sheetId } = mockPush.mock.calls[0][1] as { sheetId: string };
    mockIsPhoneSheet = false;
    view.rerender(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    expect(readEarnOffersSheet(sheetId)).toBeUndefined();
  });

  it('opens nothing from the card of an offer shown alone', () => {
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="a"
        offerOnly
      />,
    );
    expect(
      screen.getByTestId('offer-card-a').getAttribute('data-opens'),
    ).toBeNull();
  });

  it('opens nothing while the form runs', () => {
    render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    act(() => {
      mockBeginRunning?.();
    });
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("keeps the offer's strip under the form until the keyboard or the in-app keypad is up (P491)", () => {
    const view = render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    expect(screen.getByTestId('earn-phone-strip').textContent).toContain(
      'details-a',
    );
    // OK-70031: Android reports no keyboard for the form's in-app keypad
    const { result: keypad } = renderHook(() =>
      useAmountKeypadRaise({ blurAmount: jest.fn(), isLocked: false }),
    );
    act(() => keypad.current.onKeypadFocusChange(true));
    expect(screen.queryByTestId('earn-phone-strip')).toBeNull();
    act(() => keypad.current.onKeypadFocusChange(false));
    expect(screen.getByTestId('earn-phone-strip')).toBeTruthy();
    mockKeyboardShown = true;
    view.rerender(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    expect(screen.queryByTestId('earn-phone-strip')).toBeNull();
  });

  it("pushes the vault's page into the panel, which stays open (P490)", () => {
    render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    expect(mockPush).toHaveBeenCalledWith(
      EModalStakingRoutes.EarnSheetVaultDetails,
      expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
        provider: 'A',
        vault: '0xa',
        vaultName: 'Alpha',
      }),
    );
    expect(mockPopStack).not.toHaveBeenCalled();
    expect(mockPushProtocolDetails).not.toHaveBeenCalled();
  });

  // VAULT-ORIGIN: the panel a vault page's own Deposit opened goes back to
  // that page from its offer's Details, never pushing a second one over it
  it('goes back to the vault page that opened the panel on its offer', () => {
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="a"
        vaultPageOfferKey="a"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockPushProtocolDetails).not.toHaveBeenCalled();
  });

  it("pushes another offer's page into the panel a vault page opened", () => {
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        vaultPageOfferKey="b"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    expect(mockPush).toHaveBeenCalledWith(
      EModalStakingRoutes.EarnSheetVaultDetails,
      expect.objectContaining({ provider: 'A', vault: '0xa' }),
    );
    expect(mockPopStack).not.toHaveBeenCalled();
  });

  it("pushes a market's reserve page into the panel on its supply side (LEND-05)", () => {
    mockVisibleOffers = [
      {
        kind: 'lending',
        key: 'market',
        apr: 3,
        isFixedRate: false,
        offer: {
          symbol: 'USDC',
          reserveAddress: '0xreserve',
          logoURI: 'usdc.png',
          market: {
            networkId: 'evm--1',
            provider: 'aave',
            marketAddress: '0xmarket',
          },
        },
      },
    ] as unknown as typeof mockOffers;
    render(<EarnOffersDeposit symbol="USDC" networkId="evm--1" />);
    fireEvent.click(screen.getByRole('button', { name: 'details-market' }));
    expect(mockPush).toHaveBeenCalledWith(
      EModalStakingRoutes.BorrowReserveDetails,
      expect.objectContaining({
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: '0xmarket',
        reserveAddress: '0xreserve',
        symbol: 'USDC',
        tab: 'supply',
      }),
    );
    expect(mockPopStack).not.toHaveBeenCalled();
  });
});

describe('USD.AI strategy payKey isolation and Ethereum WETH direct payRoute (OK-70861, OK-70843)', () => {
  it('forces Arbitrum USDC payKey on USD.AI strategy rows and strips synthetic payKey when leaving the strategy or switching header asset', () => {
    mockVisibleOffers = [
      {
        kind: 'protocol',
        key: 'arb-morpho-usdc',
        apr: 6,
        isFixedRate: false,
        item: {
          symbol: 'USDC',
          network: { networkId: 'evm--42161' },
          provider: { name: 'Morpho', vaultName: 'Morpho USDC', vault: '0xm' },
        },
      },
      {
        kind: 'protocol',
        key: 'arb-usdai-strategy',
        apr: 11.4,
        isFixedRate: false,
        strategyKind: 'usdai-usdc',
        item: {
          symbol: 'USDai',
          network: { networkId: 'evm--42161' },
          provider: {
            name: 'USD.AI',
            vaultName: 'Staked USDai',
            vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
          },
        },
      },
    ] as unknown as typeof mockOffers;

    const view = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        startPayKey="evm--42161|0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9"
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe(
      'evm--42161|0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
    );

    // Selecting USD.AI strategy overrides incompatible USDT payKey to synthetic Arbitrum USDC key
    fireEvent.click(screen.getByRole('button', { name: 'arb-usdai-strategy' }));
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');

    // Manually picking Arbitrum USDai inside the strategy is preserved across re-renders (P2-R2-02)
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.(
        'evm--42161|0x0a1a1a107e45b7ced86833863f482bc5f4ed82ef',
      );
    });
    view.rerender(<EarnOffersDeposit symbol="USDC" networkId="evm--42161" />);
    expect(mockCurrentForm.payWith?.selectedKey).toBe(
      'evm--42161|0x0a1a1a107e45b7ced86833863f482bc5f4ed82ef',
    );

    // Manually picking non-held Arbitrum USDai via real picker key format is ALSO preserved (P2-R2-02)
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.(
        'earn-pay-picked|evm--42161|0x0a1a1a107e45b7ced86833863f482bc5f4ed82ef|wallet-a',
      );
    });
    view.rerender(<EarnOffersDeposit symbol="USDC" networkId="evm--42161" />);
    expect(mockCurrentForm.payWith?.selectedKey).toBe(
      'earn-pay-picked|evm--42161|0x0a1a1a107e45b7ced86833863f482bc5f4ed82ef|wallet-a',
    );

    // Simulating the form storing synthetic USD_AI_USDC_PAY_KEY, then switching header asset to plain USDai strips it
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('usdai-usdc');
    });
    mockVisibleOffers = [
      {
        kind: 'protocol',
        key: 'arb-usdai-plain',
        apr: 11.4,
        isFixedRate: false,
        item: {
          symbol: 'USDai',
          network: { networkId: 'evm--42161' },
          provider: {
            name: 'USD.AI',
            vaultName: 'Staked USDai',
            vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
          },
        },
      },
    ] as unknown as typeof mockOffers;
    view.rerender(<EarnOffersDeposit symbol="USDai" networkId="evm--42161" />);
    expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
  });

  it('preserves manually picked Arbitrum USDai payKey and typed amount on USD.AI strategy across external wallet owner switches (P2-R4-01)', () => {
    const externalId = 'external--60--a';
    const addresses = [
      '0x00000000000000000000000000000000000000aa',
      '0x00000000000000000000000000000000000000bb',
    ];
    const externalActive = (selectedIndex: number) => {
      const address = addresses[selectedIndex];
      const dbAccount = {
        id: externalId,
        name: 'External',
        type: undefined,
        coinType: '60',
        impl: 'evm',
        path: '',
        pub: '',
        address: '',
        addresses: {},
        connectedAddresses: { evm: addresses.join(',') },
        selectedAddress: { evm: selectedIndex },
        connectionInfoRaw: undefined,
      };
      return {
        ...defaultActiveAccountInfo(),
        ready: true,
        isOthersWallet: true,
        wallet: {
          id: 'external',
          name: 'External',
          type: 'external' as const,
          backuped: true,
          accounts: [externalId],
          nextIds: {},
          walletNo: 0,
        },
        dbAccount,
        account: {
          ...dbAccount,
          address,
          addressDetail: {
            isValid: true,
            networkId: 'evm--42161',
            address,
            baseAddress: address,
            normalizedAddress: address,
            displayAddress: address,
            allowEmptyAddress: false,
          },
        },
      };
    };
    mockVisibleOffers = [
      {
        kind: 'protocol',
        key: 'arb-morpho-usdc',
        apr: 6,
        isFixedRate: false,
        item: {
          symbol: 'USDC',
          network: { networkId: 'evm--42161' },
          provider: { name: 'Morpho', vaultName: 'Morpho USDC', vault: '0xm' },
        },
      },
      {
        kind: 'protocol',
        key: 'arb-usdai-strategy',
        apr: 11.4,
        isFixedRate: false,
        strategyKind: 'usdai-usdc',
        item: {
          symbol: 'USDai',
          network: { networkId: 'evm--42161' },
          provider: {
            name: 'USD.AI',
            vaultName: 'Staked USDai',
            vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
          },
        },
      },
    ] as unknown as typeof mockOffers;
    mockUseExternalActive = true;
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'external',
        othersWalletAccountId: externalId,
      },
    });
    mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(0) });
    mockExternalOwnerToken = 'owner-a';
    const pickedUsdAiKey =
      'earn-pay-picked|evm--42161|0x0a1a1a107e45b7ced86833863f482bc5f4ed82ef|wallet-a';
    const tree = (
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-usdai-strategy"
      />
    );
    const view = render(tree);
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
    act(() => {
      mockCurrentForm.onAmountChange?.('2');
      mockCurrentForm.payWith?.onSelectedKeyChange?.(pickedUsdAiKey);
    });
    expect(mockCurrentForm.payWith?.selectedKey).toBe(pickedUsdAiKey);

    // Switch external wallet A -> B: wallet B starts clean on default Arbitrum USDC
    act(() => {
      mockExternalOwnerToken = 'owner-b';
      mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(1) });
    });
    view.rerender(tree);
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');

    // Switch external wallet B -> A: wallet A restores both typed amount and picked Arbitrum USDai
    act(() => {
      mockExternalOwnerToken = 'owner-a';
      mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(0) });
    });
    view.rerender(tree);
    expect(mockCurrentForm.initialAmount).toBe('2');
    expect(mockCurrentForm.payWith?.selectedKey).toBe(pickedUsdAiKey);

    // Leaving the strategy on wallet A clears strategyPickedPayKey in wallet A's draft;
    // when wallet A later reopens on the USD.AI USDC strategy, the old 2 USDai draft must not become 2 USDC
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-usdc' }));
    act(() => {
      mockExternalOwnerToken = 'owner-b';
      mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(1) });
    });
    view.rerender(tree);
    act(() => {
      mockExternalOwnerToken = 'owner-a';
      mockSelectorStore.set(activeAccountsAtom(), { 0: externalActive(0) });
    });
    view.rerender(tree);
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
  });

  it('clears incompatible ETH high-precision amount when switching onto USD.AI strategy while preserving valid USDC amounts (P2-R5-02)', () => {
    mockVisibleOffers = [
      {
        kind: 'protocol',
        key: 'eth-morpho-usdc',
        apr: 6,
        isFixedRate: false,
        item: {
          symbol: 'USDC',
          network: { networkId: 'evm--1' },
          provider: { name: 'Morpho', vaultName: 'Morpho USDC', vault: '0xm' },
        },
      },
      {
        kind: 'protocol',
        key: 'arb-usdai-strategy',
        apr: 11.4,
        isFixedRate: false,
        strategyKind: 'usdai-usdc',
        item: {
          symbol: 'USDai',
          network: { networkId: 'evm--42161' },
          provider: {
            name: 'USDai',
            vaultName: 'Staked USDai',
            vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
          },
        },
      },
    ] as unknown as typeof mockOffers;
    const onAmountChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        onAmountChange={onAmountChange}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--1|native-eth');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        isNative: true,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('0.12345678');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-usdai-strategy' }));
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(onAmountChange).toHaveBeenLastCalledWith('');

    // Switching back to Ethereum Morpho USDC and paying in Ethereum USDC with valid 6-decimal amount carries cleanly
    fireEvent.click(screen.getByRole('button', { name: 'eth-morpho-usdc' }));
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.(
        'evm--1|0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDC',
        networkId: 'evm--1',
        address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        isNative: false,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('12.345678');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-usdai-strategy' }));
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
    expect(mockCurrentForm.initialAmount).toBe('12.345678');
  });

  it('clears cross-currency amounts across header assetPick switches ETH -> Arbitrum USDC USD.AI strategy -> ETH (P2-R6-03)', () => {
    const baseProvider = {
      group: EStakeProtocolGroupEnum.Available,
      logoURI: '',
      website: '',
      rewardUnit: 'APY' as const,
      poolFee: '0',
      totalStaked: '0',
      totalStakedFiatValue: '0',
      totalFiatValue: '0',
      minStakeAmount: '0',
      maxStakeAmount: '0',
      buttonStake: true,
      buttonUnstake: true,
      alerts: [],
    };
    const ethOffer: IEarnDesktopHoldOffer = {
      kind: 'protocol',
      key: 'eth-etherfi',
      apr: 3.5,
      isFixedRate: false,
      item: {
        symbol: 'ETH',
        isEarning: false,
        network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
        provider: {
          ...baseProvider,
          name: 'EtherFi',
          vaultName: 'Liquid ETH',
          vault: '0xf0bb20865277abd641a307ece5ee04e79073416c',
        },
      },
    };
    const arbUsdAiStrategyOffer: IEarnDesktopHoldOffer = {
      kind: 'protocol',
      key: 'arb-usdai-strategy',
      apr: 11.4,
      isFixedRate: false,
      strategyKind: 'usdai-usdc',
      item: {
        symbol: 'USDai',
        isEarning: false,
        network: { networkId: 'evm--42161', name: 'Arbitrum', logoURI: '' },
        provider: {
          ...baseProvider,
          name: 'USDai',
          vaultName: 'Staked USDai',
          vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
        },
      },
    };
    const networkAssets: IEarnNetworkAssets = {
      tokens: [],
      offersBySymbol: new Map([
        ['eth', [ethOffer]],
        ['usdc', [arbUsdAiStrategyOffer]],
      ]),
      heldNetworkIdsBySymbol: new Map(),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['USDC']),
      isLoaded: true,
    };
    const onAmountChange = jest.fn();
    const view = render(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        assetPick={{ kind: 'token', symbol: 'ETH', networkId: 'evm--1' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    act(() => {
      mockCurrentForm.onAmountChange?.('0.125');
    });

    // Switch header assetPick from ETH to Arbitrum USDC (USD.AI strategy): 0.125 ETH must not become 0.125 USDC
    view.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(onAmountChange).toHaveBeenLastCalledWith('');

    // Enter 2 USDC on USD.AI strategy, then switch header assetPick back to ETH: 2 USDC must not become 2 ETH
    act(() => {
      mockCurrentForm.onAmountChange?.('2');
    });
    view.rerender(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        assetPick={{ kind: 'token', symbol: 'ETH', networkId: 'evm--1' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(onAmountChange).toHaveBeenLastCalledWith('');

    // Explicit ETH payKey + real onTokenChange reporting across ETH -> Arbitrum USDC strategy -> ETH also clears in both directions
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--1|native-eth');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        isNative: true,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('0.125');
    });
    view.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe('usdai-usdc');
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDC',
        networkId: 'evm--42161',
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        isNative: false,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('2');
    });
    view.rerender(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        assetPick={{ kind: 'token', symbol: 'ETH', networkId: 'evm--1' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe('evm--1|native-eth');
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(onAmountChange).toHaveBeenLastCalledWith('');
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        isNative: true,
        isPicked: true,
      });
    });
    expect(mockCurrentForm.initialAmount).toBeUndefined();
  });

  it('remounts the deposit form when switching on the same Arbitrum network between USD.AI USDC strategy and plain USDai offer without leaking typedAmountRef across currencies (OK-70861, OK-70862)', () => {
    const usdAiKey = 'USDai'.toLowerCase();
    const strategyKey = `strategy:${usdAiKey}-usdc:arb-${usdAiKey}`;
    const plainKey = `arb-${usdAiKey}`;
    const usdAiOffer = {
      kind: 'protocol' as const,
      key: plainKey,
      apr: 12.5,
      isFixedRate: false,
      item: {
        symbol: 'USDai',
        tokenAddress: '0x0A1a1A107E45b7Ced86833863f482BC5f4ed82EF',
        network: { networkId: 'evm--42161' },
        provider: {
          name: 'USDai',
          vaultName: 'Staked USDai',
          vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
        },
      },
    };
    const usdAiStrategyOffer = {
      ...usdAiOffer,
      key: strategyKey,
      strategyKind: `${usdAiKey}-usdc` as 'usdai-usdc',
    };
    const morphoArbUsdcOffer = {
      kind: 'protocol' as const,
      key: 'arb-morpho-usdc',
      apr: 5.2,
      isFixedRate: false,
      item: {
        symbol: 'USDC',
        tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        network: { networkId: 'evm--42161' },
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho USDC',
          vault: '0x9999999999999999999999999999999999999999',
        },
      },
    };
    mockVisibleOffers = [
      usdAiOffer,
      usdAiStrategyOffer,
      morphoArbUsdcOffer,
    ] as unknown as typeof mockOffers;
    const networkAssets: IEarnNetworkAssets = {
      tokens: [],
      offersBySymbol: new Map([
        [usdAiKey, [usdAiOffer as never]],
        ['usdc', [usdAiStrategyOffer as never, morphoArbUsdcOffer as never]],
      ]),
      heldNetworkIdsBySymbol: new Map(),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['USDC']),
      isLoaded: true,
    };
    const onAmountChange = jest.fn();
    const mountsAtStart = mockFormMountCount;

    const view = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockFormMountCount).toBe(mountsAtStart + 1);
    expect(mockCurrentForm.payWith?.selectedKey).toBe(`${usdAiKey}-usdc`);
    act(() => {
      mockCurrentForm.onAmountChange?.('2');
    });

    // Same-network, same-vault switch from Arbitrum USDC USD.AI strategy -> Arbitrum USDai plain offer must remount and clear
    view.rerender(
      <EarnOffersDeposit
        symbol="USDai"
        networkId="evm--42161"
        offerKey={plainKey}
        assetPick={{ kind: 'token', symbol: 'USDai', networkId: 'evm--42161' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockFormMountCount).toBe(mountsAtStart + 2);
    expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(onAmountChange).toHaveBeenLastCalledWith('');

    // Reverse same-network switch from Arbitrum USDai plain offer (0.125 USDai) -> Arbitrum USDC (landing on Morpho USDC first, then USD.AI strategy) must remount and clear
    act(() => {
      mockCurrentForm.onAmountChange?.('0.125');
    });
    view.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={networkAssets}
        onAmountChange={onAmountChange}
      />,
    );
    expect(mockFormMountCount).toBe(mountsAtStart + 3);
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    expect(onAmountChange).toHaveBeenLastCalledWith('');

    fireEvent.click(screen.getByRole('button', { name: strategyKey }));
    expect(mockFormMountCount).toBe(mountsAtStart + 4);
    expect(mockCurrentForm.payWith?.selectedKey).toBe(`${usdAiKey}-usdc`);
    expect(mockCurrentForm.initialAmount).toBeUndefined();

    // Same-currency card click on Arbitrum USDC from USD.AI USDC strategy -> Morpho USDC remounts and preserves compatible 6-decimal USDC amount
    act(() => {
      mockCurrentForm.onAmountChange?.('12.345678');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-usdc' }));
    expect(mockFormMountCount).toBe(mountsAtStart + 5);
    expect(mockCurrentForm.initialAmount).toBe('12.345678');
  });

  it('omits swap badge when paying an Ethereum ether.fi ETH offer directly with WETH', () => {
    mockVisibleOffers = [
      {
        kind: 'protocol',
        key: 'eth-etherfi',
        apr: 3.5,
        isFixedRate: false,
        item: {
          symbol: 'ETH',
          network: { networkId: 'evm--1' },
          provider: {
            name: 'EtherFi',
            vaultName: 'Liquid ETH',
            vault: '0xf0bb20865277abd641a307ece5ee04e79073416c',
          },
        },
      },
      {
        kind: 'protocol',
        key: 'eth-morpho',
        apr: 2.9,
        isFixedRate: false,
        item: {
          symbol: 'ETH',
          network: { networkId: 'evm--1' },
          provider: {
            name: 'Morpho',
            vaultName: 'Morpho ETH',
            vault: '0x1111111111111111111111111111111111111111',
          },
        },
      },
    ] as unknown as typeof mockOffers;

    render(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        offerKey="eth-etherfi"
        networkAssets={{
          tokens: [],
          offersBySymbol: new Map(),
          heldNetworkIdsBySymbol: new Map(),
          networks: [],
          networkById: new Map(),
          stableSymbols: new Set(),
          isLoaded: false,
        }}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'WETH',
        networkId: 'evm--1',
        address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
        isNative: false,
        isPicked: true,
      });
    });
    expect(
      screen
        .getByTestId('offer-card-eth-etherfi')
        .getAttribute('data-pay-route'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('offer-card-eth-morpho')
        .getAttribute('data-pay-route'),
    ).toBe('swap');

    // A non-canonical namesake WETH contract on Ethereum still requires a swap (P2-R2-04)
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'WETH',
        networkId: 'evm--1',
        address: '0x2222222222222222222222222222222222222222',
        isNative: false,
        isPicked: true,
      });
    });
    expect(
      screen
        .getByTestId('offer-card-eth-etherfi')
        .getAttribute('data-pay-route'),
    ).toBe('swap');

    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDC',
        networkId: 'evm--1',
        isPicked: true,
      });
    });
    expect(
      screen
        .getByTestId('offer-card-eth-etherfi')
        .getAttribute('data-pay-route'),
    ).toBe('swap');

    // P2-R9-03: Multi-asset direct deposit inputs reported from /v1/asset-list (e.g. weETH) omit Swap badge on ether.fi Liquid ETH while keeping Swap on Morpho ETH
    const weEthAddress = '0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee';
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'weETH',
        networkId: 'evm--1',
        address: weEthAddress,
        isNative: false,
        isPicked: true,
        directPayInputs: [
          { isNative: true },
          {
            address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
            isNative: false,
          },
          { address: weEthAddress, isNative: false },
        ],
      });
    });
    expect(
      screen
        .getByTestId('offer-card-eth-etherfi')
        .getAttribute('data-pay-route'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('offer-card-eth-morpho')
        .getAttribute('data-pay-route'),
    ).toBe('swap');
  });

  it('binds amount drafts to actual payment currency across ETH-only fallback, USDC-only same-vault switches, and external wallet A->B->A restores (P2-R9-01)', () => {
    const usdAiKey = 'USDai'.toLowerCase();
    const strategyKey = `strategy:${usdAiKey}-usdc:arb-${usdAiKey}`;
    const plainKey = `arb-${usdAiKey}`;
    const usdAiOffer = {
      kind: 'protocol' as const,
      key: plainKey,
      apr: 12.5,
      isFixedRate: false,
      item: {
        symbol: 'USDai',
        tokenAddress: '0x0A1a1A107E45b7Ced86833863f482BC5f4ed82EF',
        network: { networkId: 'evm--42161' },
        provider: {
          name: 'USDai',
          vaultName: 'Staked USDai',
          vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
        },
      },
    };
    const usdAiStrategyOffer = {
      ...usdAiOffer,
      key: strategyKey,
      strategyKind: `${usdAiKey}-usdc` as 'usdai-usdc',
    };
    const morphoArbUsdcOffer = {
      kind: 'protocol' as const,
      key: 'arb-morpho-usdc',
      apr: 5.2,
      isFixedRate: false,
      item: {
        symbol: 'USDC',
        tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        network: { networkId: 'evm--42161' },
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho USDC',
          vault: '0x9999999999999999999999999999999999999999',
        },
      },
    };
    mockVisibleOffers = [
      usdAiOffer,
      usdAiStrategyOffer,
      morphoArbUsdcOffer,
    ] as unknown as typeof mockOffers;

    // 1. Wallet holds ONLY ETH (0 USDC): typing 0.125 USDC on USD.AI strategy and switching to Morpho USDC (which falls back to ETH) clears 0.125
    const ethOnlyAssets: IEarnNetworkAssets = {
      tokens: [],
      offersBySymbol: new Map([
        [usdAiKey, [usdAiOffer as never]],
        ['usdc', [usdAiStrategyOffer as never, morphoArbUsdcOffer as never]],
      ]),
      heldNetworkIdsBySymbol: new Map([['eth', ['evm--1']]]),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['USDC']),
      isLoaded: true,
    };
    const ethOnlyView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={ethOnlyAssets}
      />,
    );
    act(() => {
      mockCurrentForm.onAmountChange?.('0.125');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-usdc' }));
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    ethOnlyView.unmount();

    // 2. Wallet holds ONLY Arbitrum USDC (0 USDai): both USD.AI strategy and plain USDai pay in USDC, so switching preserves 25 USDC
    const usdcOnlyAssets: IEarnNetworkAssets = {
      tokens: [],
      offersBySymbol: new Map([
        [usdAiKey, [usdAiOffer as never]],
        ['usdc', [usdAiStrategyOffer as never, morphoArbUsdcOffer as never]],
      ]),
      heldNetworkIdsBySymbol: new Map([['usdc', ['evm--42161']]]),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['USDC']),
      isLoaded: true,
    };
    const usdcOnlyView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={usdcOnlyAssets}
      />,
    );
    act(() => {
      mockCurrentForm.onAmountChange?.('25');
    });
    usdcOnlyView.rerender(
      <EarnOffersDeposit
        symbol="USDai"
        networkId="evm--42161"
        offerKey={plainKey}
        assetPick={{ kind: 'token', symbol: 'USDai', networkId: 'evm--42161' }}
        networkAssets={usdcOnlyAssets}
      />,
    );
    expect(mockCurrentForm.initialAmount).toBe('25');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    usdcOnlyView.unmount();

    // 3. External wallet A manually picks ETH on Morpho USDC and types 0.125, switches A -> B -> A restoring initial USD.AI strategy: 0.125 ETH must NOT restore as 0.125 USDC
    const externalId = 'external--wc--r9--0';
    mockUseExternalActive = true;
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'external',
        othersWalletAccountId: externalId,
      },
    });
    mockSelectorStore.set(activeAccountsAtom(), {
      0: {
        ...defaultActiveAccountInfo(),
        account: {
          id: externalId,
          address: '0x1111111111111111111111111111111111111111',
        } as never,
      },
    });
    mockExternalOwnerToken = 'owner-r9-a';
    const extView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={ethOnlyAssets}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-usdc' }));
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--1|native-eth');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        isNative: true,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('0.125');
    });
    act(() => {
      mockExternalOwnerToken = 'owner-r9-b';
      mockSelectorStore.set(activeAccountsAtom(), {
        0: {
          ...defaultActiveAccountInfo(),
          account: {
            id: externalId,
            address: '0x2222222222222222222222222222222222222222',
          } as never,
        },
      });
    });
    extView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={ethOnlyAssets}
      />,
    );
    expect(mockCurrentForm.initialAmount).toBeUndefined();

    act(() => {
      mockExternalOwnerToken = 'owner-r9-a';
      mockSelectorStore.set(activeAccountsAtom(), {
        0: {
          ...defaultActiveAccountInfo(),
          account: {
            id: externalId,
            address: '0x1111111111111111111111111111111111111111',
          } as never,
        },
      });
    });
    extView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey={strategyKey}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={ethOnlyAssets}
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe(`${usdAiKey}-usdc`);
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    extView.unmount();

    // 4. Local-network fallback priority (P2-R9-01): Arbitrum ETH $100 + Solana SOL $500 (0 USDC) keeps 0.01 ETH across two Arbitrum Morpho USDC offers
    mockUseExternalActive = false;
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: defaultSelectedAccount(),
    });
    const morphoArbUsdcSecondOffer = {
      ...morphoArbUsdcOffer,
      key: 'arb-morpho-usdc-2',
      apr: 4.8,
      item: {
        ...morphoArbUsdcOffer.item,
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho USDC 2',
          vault: '0x8888888888888888888888888888888888888888',
        },
      },
    };
    mockVisibleOffers = [
      morphoArbUsdcOffer,
      morphoArbUsdcSecondOffer,
    ] as unknown as typeof mockOffers;
    const localEthOverSolAssets: IEarnNetworkAssets = {
      tokens: [
        {
          symbol: 'SOL',
          name: 'Solana',
          logoURI: '',
          type: 'sol',
          fiatValue: 500,
          balance: '3',
          networks: [
            { id: 'sol--101', name: 'Solana', logoURI: '', fiatValue: 500 },
          ],
          addresses: [],
        },
        {
          symbol: 'ETH',
          name: 'Ethereum',
          logoURI: '',
          type: 'eth',
          fiatValue: 100,
          balance: '0.04',
          networks: [
            { id: 'evm--42161', name: 'Arbitrum', logoURI: '', fiatValue: 100 },
          ],
          addresses: [],
        },
      ],
      offersBySymbol: new Map([
        [
          'usdc',
          [morphoArbUsdcOffer as never, morphoArbUsdcSecondOffer as never],
        ],
      ]),
      heldNetworkIdsBySymbol: new Map([
        ['sol', ['sol--101']],
        ['eth', ['evm--42161']],
      ]),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['USDC']),
      isLoaded: true,
    };
    const localPriorityView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-usdc"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={localEthOverSolAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--42161',
        isNative: true,
        isPicked: false,
      });
      mockCurrentForm.onAmountChange?.('0.01');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-usdc-2' }));
    expect(mockCurrentForm.initialAmount).toBe('0.01');
    localPriorityView.unmount();

    // 5. External wallet A picks held ETH ('evm--42161|native') and types 0.125; after A -> B -> A, ETH is gone and form reports default USDC (isPicked: false) -> clears 0.125
    mockUseExternalActive = true;
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'external',
        othersWalletAccountId: externalId,
      },
    });
    mockSelectorStore.set(activeAccountsAtom(), {
      0: {
        ...defaultActiveAccountInfo(),
        account: {
          id: externalId,
          address: '0x1111111111111111111111111111111111111111',
        } as never,
      },
    });
    mockExternalOwnerToken = 'owner-held-eth-a';
    const heldEthRestoreView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-usdc"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={usdcOnlyAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--42161|native');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--42161',
        isNative: true,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('0.125');
    });
    act(() => {
      mockExternalOwnerToken = 'owner-held-eth-b';
      mockSelectorStore.set(activeAccountsAtom(), {
        0: {
          ...defaultActiveAccountInfo(),
          account: {
            id: externalId,
            address: '0x2222222222222222222222222222222222222222',
          } as never,
        },
      });
    });
    heldEthRestoreView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-usdc"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={usdcOnlyAssets}
      />,
    );
    act(() => {
      mockExternalOwnerToken = 'owner-held-eth-a';
      mockSelectorStore.set(activeAccountsAtom(), {
        0: {
          ...defaultActiveAccountInfo(),
          account: {
            id: externalId,
            address: '0x1111111111111111111111111111111111111111',
          } as never,
        },
      });
    });
    heldEthRestoreView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-usdc"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={usdcOnlyAssets}
      />,
    );
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDC',
        networkId: 'evm--42161',
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        isNative: false,
        isPicked: false,
      });
    });
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    heldEthRestoreView.unmount();

    // 6. Phone earnSheet strategy details handoff (P2-R10-02): opening plain Arbitrum USDai offer with explicit startPayKey keeps USDC preference
    mockUseExternalActive = false;
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: defaultSelectedAccount(),
    });
    mockVisibleOffers = [usdAiOffer] as unknown as typeof mockOffers;
    const sheetDetailsView = render(
      <EarnOffersDeposit
        symbol="USDai"
        networkId="evm--42161"
        offerKey={plainKey}
        startPayKey={`${usdAiKey}-usdc`}
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe(`${usdAiKey}-usdc`);
    sheetDetailsView.unmount();
  });

  it('omits Swap badge on ether.fi Liquid ETH when default unpicked weETH is used under ETH class comparison (P2-R9-03)', () => {
    const weEthAddress = '0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee';
    const etherFiEthOffer = {
      kind: 'protocol' as const,
      key: 'eth-etherfi',
      apr: 3.5,
      isFixedRate: false,
      item: {
        symbol: 'ETH',
        network: { networkId: 'evm--1' },
        provider: {
          name: 'EtherFi',
          vaultName: 'Liquid ETH',
          vault: '0xf0bb20865277abd641a307ece5ee04e79073416c',
        },
      },
    };
    const morphoEthOffer = {
      kind: 'protocol' as const,
      key: 'eth-morpho',
      apr: 2.9,
      isFixedRate: false,
      item: {
        symbol: 'ETH',
        network: { networkId: 'evm--1' },
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho ETH',
          vault: '0x1111111111111111111111111111111111111111',
        },
      },
    };
    mockVisibleOffers = [
      etherFiEthOffer,
      morphoEthOffer,
    ] as unknown as typeof mockOffers;
    render(
      <EarnOffersDeposit
        symbol="weETH"
        networkId="evm--1"
        assetPick={{ kind: 'class', assetClass: 'eth' }}
        networkAssets={{
          tokens: [
            {
              symbol: 'weETH',
              name: 'Wrapped eETH',
              logoURI: '',
              type: 'eth',
              fiatValue: 2500,
              balance: '1',
              networks: [{ id: 'evm--1', name: 'Ethereum', logoURI: '' }],
              addresses: [{ networkId: 'evm--1', address: weEthAddress }],
              isListed: true,
            },
            {
              symbol: 'ETH',
              name: 'Ethereum',
              logoURI: '',
              type: 'eth',
              networks: [{ id: 'evm--1', name: 'Ethereum', logoURI: '' }],
              addresses: [],
              isListed: true,
            },
          ],
          offersBySymbol: new Map([
            ['eth', [etherFiEthOffer as never, morphoEthOffer as never]],
          ]),
          heldNetworkIdsBySymbol: new Map([['weeth', ['evm--1']]]),
          networks: [],
          networkById: new Map(),
          stableSymbols: new Set(),
          isLoaded: true,
        }}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'weETH',
        networkId: 'evm--1',
        address: weEthAddress,
        isNative: false,
        isPicked: false,
        directPayInputs: [
          { isNative: true },
          {
            address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
            isNative: false,
          },
          { address: weEthAddress, isNative: false },
        ],
      });
    });
    expect(
      screen
        .getByTestId('offer-card-eth|eth-etherfi')
        .getAttribute('data-pay-route'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('offer-card-eth|eth-morpho')
        .getAttribute('data-pay-route'),
    ).toBe('swap');
  });

  it('preserves swap handoff amount without remounting across full-balance and unpicked-default sUSDe->WETH refresh transitions and ranks Arbitrum ETH over USDT via heldFiatBySymbol (P1-R10-01, P2-R9-01)', () => {
    const etherFiEthOffer = {
      kind: 'protocol' as const,
      key: 'eth-etherfi',
      apr: 3.5,
      isFixedRate: false,
      item: {
        symbol: 'ETH',
        network: { networkId: 'evm--1' },
        provider: {
          name: 'EtherFi',
          vaultName: 'Liquid ETH',
          vault: '0xf0bb20865277abd641a307ece5ee04e79073416c',
        },
      },
    };
    mockVisibleOffers = [etherFiEthOffer] as unknown as typeof mockOffers;
    const wethKey = 'evm--1|0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
    const stakedUsdKey = 'evm--1|0x9d39a5de30e57443bff2a8307a4256c8797a3497';

    // Case A (Row 2): Manually picked 32 sUSDe fully swapped, wallet refresh leaves ETH + WETH
    const mountsBeforeRow2 = mockFormMountCount;
    const row2View = render(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        offerKey="eth-etherfi"
      />,
    );
    expect(mockFormMountCount).toBe(mountsBeforeRow2 + 1);
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.(stakedUsdKey);
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'sUSDe',
        networkId: 'evm--1',
        address: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497',
        isNative: false,
        isPicked: true,
      });
      mockCurrentForm.onAmountChange?.('32');
    });
    act(() => {
      mockCurrentForm.payWith?.onHandoffAmount?.({
        amount: '0.0123',
        symbol: 'WETH',
      });
    });
    // Child UniversalStake mounts and echoes initialAmount via onAmountChange BEFORE parent StakeSection reports WETH via onTokenChange
    act(() => {
      mockCurrentForm.onAmountChange?.('0.0123');
    });
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'WETH',
        networkId: 'evm--1',
        address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
        isNative: false,
        isPicked: true,
      });
    });
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.(wethKey);
    });
    expect(mockFormMountCount).toBe(mountsBeforeRow2 + 1);
    expect(mockCurrentForm.initialAmount).toBe('0.0123');
    expect(mockCurrentForm.payWith?.selectedKey).toBe(wethKey);
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('WETH');
    row2View.unmount();

    // Case B (Row 3): Default unpicked sUSDe (remains largest holding after swap), wallet refresh switches to WETH key
    const mountsBeforeRow3 = mockFormMountCount;
    const row3View = render(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        offerKey="eth-etherfi"
      />,
    );
    expect(mockFormMountCount).toBe(mountsBeforeRow3 + 1);
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'sUSDe',
        networkId: 'evm--1',
        address: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497',
        isNative: false,
        isPicked: false,
      });
      mockCurrentForm.onAmountChange?.('32');
    });
    act(() => {
      mockCurrentForm.payWith?.onHandoffAmount?.({
        amount: '0.0123',
        symbol: 'WETH',
      });
    });
    // Child UniversalStake echoes initialAmount before WETH payToken or payKey reports
    act(() => {
      mockCurrentForm.onAmountChange?.('0.0123');
    });
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'WETH',
        networkId: 'evm--1',
        address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
        isNative: false,
        isPicked: true,
      });
    });
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.(wethKey);
    });
    expect(mockFormMountCount).toBe(mountsBeforeRow3 + 1);
    expect(mockCurrentForm.initialAmount).toBe('0.0123');
    expect(mockCurrentForm.payWith?.selectedKey).toBe(wethKey);
    row3View.unmount();

    // Case C (P2-R9-01): Arbitrum ETH $100 + Arbitrum USDT $10 + Solana SOL $500 (0 USDC), while Earn catalog only lists ETH on Ethereum
    const arbMorpho1 = {
      kind: 'protocol' as const,
      key: 'arb-morpho-1',
      apr: 5.5,
      isFixedRate: false,
      item: {
        symbol: 'USDC',
        tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        network: { networkId: 'evm--42161' },
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho 1',
          vault: '0x7777777777777777777777777777777777777777',
        },
      },
    };
    const arbMorpho2 = {
      ...arbMorpho1,
      key: 'arb-morpho-2',
      apr: 5.1,
      item: {
        ...arbMorpho1.item,
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho 2',
          vault: '0x6666666666666666666666666666666666666666',
        },
      },
    };
    mockVisibleOffers = [
      arbMorpho1,
      arbMorpho2,
    ] as unknown as typeof mockOffers;
    const multiLocalAssets: IEarnNetworkAssets = {
      tokens: [
        {
          symbol: 'ETH',
          name: 'Ethereum',
          logoURI: '',
          type: 'eth',
          // Catalog only lists ETH on Ethereum (evm--1) with $0 there!
          networks: [{ id: 'evm--1', name: 'Ethereum', logoURI: '' }],
          addresses: [],
          isListed: true,
        },
        {
          symbol: 'USDT',
          name: 'Tether',
          logoURI: '',
          type: 'stable',
          fiatValue: 10,
          balance: '10',
          networks: [
            { id: 'evm--42161', name: 'Arbitrum', logoURI: '', fiatValue: 10 },
          ],
          addresses: [],
          isListed: true,
        },
        {
          symbol: 'SOL',
          name: 'Solana',
          logoURI: '',
          type: 'sol',
          fiatValue: 500,
          balance: '3',
          networks: [
            { id: 'sol--101', name: 'Solana', logoURI: '', fiatValue: 500 },
          ],
          addresses: [],
          isListed: true,
        },
      ],
      offersBySymbol: new Map([
        ['usdc', [arbMorpho1 as never, arbMorpho2 as never]],
      ]),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--42161']],
        ['usdt', ['evm--42161']],
        ['sol', ['sol--101']],
      ]),
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--42161', 100]])],
        ['usdt', new Map([['evm--42161', 10]])],
        ['sol', new Map([['sol--101', 500]])],
      ]),
      networks: [],
      networkById: new Map(),
      stableSymbols: new Set(['USDC', 'USDT']),
      isLoaded: true,
    };
    const multiLocalView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={multiLocalAssets}
      />,
    );
    act(() => {
      mockCurrentForm.onAmountChange?.('0.01');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-2' }));
    expect(mockCurrentForm.initialAmount).toBe('0.01');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    multiLocalView.unmount();

    // Case D (P2-R9-01 stale offer default cache): Offer A starts on USDT ($10 vs ETH $1), switches to B, ETH refreshes to $100, user types 0.01 ETH, returns to A
    const beforeRefreshAssets: IEarnNetworkAssets = {
      ...multiLocalAssets,
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--42161', 1]])],
        ['usdt', new Map([['evm--42161', 10]])],
      ]),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--42161']],
        ['usdt', ['evm--42161']],
      ]),
    };
    const afterRefreshAssets: IEarnNetworkAssets = {
      ...multiLocalAssets,
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--42161', 100]])],
        ['usdt', new Map([['evm--42161', 10]])],
      ]),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--42161']],
        ['usdt', ['evm--42161']],
      ]),
    };
    const cacheRefreshView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={beforeRefreshAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--42161',
        address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
        isNative: false,
        isPicked: false,
      });
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-2' }));
    cacheRefreshView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={afterRefreshAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--42161',
        address: '',
        isNative: true,
        isPicked: false,
      });
      mockCurrentForm.onAmountChange?.('0.01');
    });
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-1' }));
    expect(mockCurrentForm.initialAmount).toBe('0.01');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    cacheRefreshView.unmount();

    // Case E (P2-R12-01 single-holding max vs cross-chain sum): Arb ETH $100 + Arb USDT $60 + Ethereum USDT $60 -> switch to Base Morpho preserves 0.01 ETH
    const baseMorphoOffer = {
      ...arbMorpho1,
      key: 'base-morpho-1',
      apr: 4.9,
      item: {
        ...arbMorpho1.item,
        tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        network: { networkId: 'evm--8453' },
        provider: {
          name: 'Morpho',
          vaultName: 'Base Morpho',
          vault: '0x5555555555555555555555555555555555555555',
        },
      },
    };
    mockVisibleOffers = [
      arbMorpho1,
      baseMorphoOffer,
    ] as unknown as typeof mockOffers;
    const splitHoldingAssets: IEarnNetworkAssets = {
      ...multiLocalAssets,
      offersBySymbol: new Map([
        ['usdc', [arbMorpho1 as never, baseMorphoOffer as never]],
      ]),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--42161']],
        ['usdt', ['evm--42161', 'evm--1']],
      ]),
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--42161', 100]])],
        [
          'usdt',
          new Map([
            ['evm--42161', 60],
            ['evm--1', 60],
          ]),
        ],
      ]),
    };
    const splitHoldingView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC' }}
        networkAssets={splitHoldingAssets}
      />,
    );
    act(() => {
      mockCurrentForm.onAmountChange?.('0.01');
    });
    fireEvent.click(screen.getByRole('button', { name: 'base-morpho-1' }));
    expect(mockCurrentForm.initialAmount).toBe('0.01');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    splitHoldingView.unmount();

    // Case F (P1-R10-01 clear-then-retype during WETH handoff before WETH key arrives): switching to Morpho ETH must NOT carry 0.0100 as sUSDe
    const morphoEthOffer = {
      kind: 'protocol' as const,
      key: 'eth-morpho',
      apr: 3.1,
      isFixedRate: false,
      item: {
        symbol: 'ETH',
        network: { networkId: 'evm--1' },
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho ETH',
          vault: '0x4444444444444444444444444444444444444444',
        },
      },
    };
    mockVisibleOffers = [
      etherFiEthOffer,
      morphoEthOffer,
    ] as unknown as typeof mockOffers;
    const clearRetypeView = render(
      <EarnOffersDeposit
        symbol="ETH"
        networkId="evm--1"
        offerKey="eth-etherfi"
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'sUSDe',
        networkId: 'evm--1',
        address: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497',
        isNative: false,
        isPicked: false,
      });
      mockCurrentForm.onAmountChange?.('32');
    });
    act(() => {
      mockCurrentForm.payWith?.onHandoffAmount?.({
        amount: '0.0123',
        symbol: 'WETH',
      });
    });
    // Before WETH key arrives, user clears input '' and types '0.0100' (still WETH), then switches to Morpho ETH (whose default pay is sUSDe)
    act(() => {
      mockCurrentForm.onAmountChange?.('');
    });
    act(() => {
      mockCurrentForm.onAmountChange?.('0.0100');
    });
    const mountsBeforeMorphoSwitch = mockFormMountCount;
    fireEvent.click(screen.getByRole('button', { name: 'eth-morpho' }));
    expect(mockFormMountCount).toBeGreaterThan(mountsBeforeMorphoSwitch);
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    clearRetypeView.unmount();

    // Case G (P2-R9-01 cross-network child-only refresh + P2-R13-01 non-payable token filtering): Arb -> Base -> child refreshes ETH > USDT while parent networkAssets stays stale & includes non-payable TEST/ZEC -> type 0.01 ETH -> back to Arb preserves 0.01 ETH
    mockVisibleOffers = [
      arbMorpho1,
      baseMorphoOffer,
    ] as unknown as typeof mockOffers;
    const staleParentWithNonPayableAssets: IEarnNetworkAssets = {
      ...splitHoldingAssets,
      payableSymbols: new Set(['eth', 'usdc', 'usdt']),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--42161']],
        ['usdt', ['evm--42161']],
        ['test', ['evm--42161']],
      ]),
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--42161', 1]])],
        ['usdt', new Map([['evm--42161', 10]])],
        ['test', new Map([['evm--42161', 500]])],
      ]),
    };
    const childRefreshView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC' }}
        networkAssets={staleParentWithNonPayableAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--42161',
        address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: () => 'USDT',
      });
    });
    fireEvent.click(screen.getByRole('button', { name: 'base-morpho-1' }));
    // Only child usePayTokens refreshes so ETH ($100) now outranks USDT ($10), while parent networkAssets rebuilds new catalog/Map references with unchanged stale balances (P2-R9-01)
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--42161',
        address: '',
        isNative: true,
        isPicked: false,
        resolveDefaultPaySymbol: () => 'ETH',
      });
      mockCurrentForm.onAmountChange?.('0.01');
    });
    const rebuiltStaleParentAssets: IEarnNetworkAssets = {
      ...staleParentWithNonPayableAssets,
      tokens: staleParentWithNonPayableAssets.tokens.map((t) => ({ ...t })),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--42161']],
        ['usdt', ['evm--42161']],
        ['test', ['evm--42161']],
      ]),
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--42161', 1]])],
        ['usdt', new Map([['evm--42161', 10]])],
        ['test', new Map([['evm--42161', 500]])],
      ]),
    };
    childRefreshView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC' }}
        networkAssets={rebuiltStaleParentAssets}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'arb-morpho-1' }));
    expect(mockCurrentForm.initialAmount).toBe('0.01');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    childRefreshView.unmount();

    // Case H (P2-R13-01 authoritative empty resolver): when all wallet holdings are non-payable (TEST/ZEC) so resolver returns undefined, fall back to depositSymbol ('USDC') rather than excluded 'TEST'
    const onlyExcludedAssets: IEarnNetworkAssets = {
      ...staleParentWithNonPayableAssets,
      tokens: [
        {
          symbol: 'TEST',
          name: 'Test Token',
          logoURI: '',
          type: 'other',
          fiatValue: 500,
          balance: '500',
          networks: [
            { id: 'evm--42161', name: 'Arbitrum', logoURI: '', fiatValue: 500 },
          ],
          addresses: [],
          isListed: true,
        },
      ],
      payableSymbols: new Set(['usdc', 'usdt']),
      heldNetworkIdsBySymbol: new Map([['test', ['evm--42161']]]),
      heldFiatBySymbol: new Map([['test', new Map([['evm--42161', 500]])]]),
      resolveDefaultPaySymbol: Object.assign(() => undefined, {
        isAuthoritative: true,
        walletFingerprint: 'only-test-500',
      }),
    };
    const excludedOnlyView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC' }}
        networkAssets={onlyExcludedAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDC',
        networkId: 'evm--42161',
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: Object.assign(() => undefined, {
          isAuthoritative: true,
          walletFingerprint: 'only-test-500',
        }),
      });
      mockCurrentForm.onAmountChange?.('25');
    });
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    fireEvent.click(screen.getByRole('button', { name: 'base-morpho-1' }));
    expect(mockCurrentForm.initialAmount).toBe('25');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    excludedOnlyView.unmount();

    // Case I (P2-R14-01 same-symbol cross-network header switch after USDC handoff clear): switching Arbitrum USDC -> Base USDC clears stale USDC handoff so 0.01 ETH carries across Base offers
    const baseMorpho2 = {
      ...baseMorphoOffer,
      key: 'base-morpho-2',
      apr: 4.5,
      item: {
        ...baseMorphoOffer.item,
        provider: {
          name: 'Morpho',
          vaultName: 'Base Morpho 2',
          vault: '0x3333333333333333333333333333333333333333',
        },
      },
    };
    mockVisibleOffers = [
      arbMorpho1,
      baseMorphoOffer,
      baseMorpho2,
    ] as unknown as typeof mockOffers;
    const sameSymbolNetAssets: IEarnNetworkAssets = {
      ...splitHoldingAssets,
      offersBySymbol: new Map([
        [
          'usdc',
          [arbMorpho1 as never, baseMorphoOffer as never, baseMorpho2 as never],
        ],
      ]),
    };
    const sameSymbolNetView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
        networkAssets={sameSymbolNetAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onHandoffAmount?.({
        amount: '10',
        symbol: 'USDC',
      });
    });
    act(() => {
      mockCurrentForm.onAmountChange?.('');
    });
    // Switch header assetPick from Arbitrum USDC to Base USDC (same symbol 'USDC', different networkId)
    sameSymbolNetView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--8453"
        offerKey="base-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--8453' }}
        networkAssets={sameSymbolNetAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--42161',
        address: '',
        isNative: true,
        isPicked: false,
      });
      mockCurrentForm.onAmountChange?.('0.01');
    });
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    fireEvent.click(screen.getByRole('button', { name: 'base-morpho-2' }));
    expect(mockCurrentForm.initialAmount).toBe('0.01');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('ETH');
    sameSymbolNetView.unmount();

    // Case J (P2-R13-01 async swapNetworks / payableSymbols arrival dropping ZEC/TEST -> onTokenChange(undefined) + onDefaultPayResolverChange): typing '25' tags 'USDC' and preserves across Base remount
    const asyncFilterView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--42161"
        offerKey="arb-morpho-1"
        assetPick={{ kind: 'token', symbol: 'USDC' }}
        networkAssets={onlyExcludedAssets}
      />,
    );
    // Before swapNetworks arrives, child briefly saw ZEC
    act(() => {
      const preFilterResolver = Object.assign(() => 'ZEC', {
        isAuthoritative: true,
        walletFingerprint: 'zec-before-filter',
      });
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(preFilterResolver);
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ZEC',
        networkId: 'zec--0',
        address: '',
        isNative: true,
        isPicked: false,
        resolveDefaultPaySymbol: preFilterResolver,
      });
    });
    // Async swapNetworks arrives: ZEC is filtered out, no payToken left -> onTokenChange(undefined) + updated empty authoritative resolver
    act(() => {
      const postFilterResolver = Object.assign(() => undefined, {
        isAuthoritative: true,
        walletFingerprint: 'zec-after-filter',
      });
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(postFilterResolver);
      mockCurrentForm.payWith?.onTokenChange?.(undefined);
    });
    act(() => {
      mockCurrentForm.onAmountChange?.('25');
    });
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    fireEvent.click(screen.getByRole('button', { name: 'base-morpho-1' }));
    expect(mockCurrentForm.initialAmount).toBe('25');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    asyncFilterView.unmount();

    // Case K (P2-R15-01 editing a landed handoff amount '10' -> '1' / '7' / '0' before switching Arbitrum USDC -> Base USDC): Base mounts with edited amount when both pay in USDC, never stale '10'
    const usdcHeldAcrossNetAssets: IEarnNetworkAssets = {
      ...sameSymbolNetAssets,
      heldNetworkIdsBySymbol: new Map([['usdc', ['evm--42161']]]),
      heldFiatBySymbol: new Map([['usdc', new Map([['evm--42161', 10]])]]),
    };
    ['1', '7', '0'].forEach((editedAmount) => {
      const editHandoffView = render(
        <EarnOffersDeposit
          symbol="USDC"
          networkId="evm--42161"
          offerKey="arb-morpho-1"
          assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--42161' }}
          networkAssets={usdcHeldAcrossNetAssets}
        />,
      );
      act(() => {
        mockCurrentForm.payWith?.onHandoffAmount?.({
          amount: '10',
          symbol: 'USDC',
        });
      });
      act(() => {
        mockCurrentForm.onAmountChange?.(editedAmount);
      });
      editHandoffView.rerender(
        <EarnOffersDeposit
          symbol="USDC"
          networkId="evm--8453"
          offerKey="base-morpho-1"
          assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--8453' }}
          networkAssets={usdcHeldAcrossNetAssets}
        />,
      );
      expect(mockCurrentForm.initialAmount).toBe(editedAmount);
      editHandoffView.unmount();
    });

    // Case L (P2-R13-01 stable class entry from USDT after async $500 ZEC / TEST filtering): typing '25' on Arbitrum USDC binds to 'USDC' (not non-held 'USDT' / 'ZEC') and survives switching to Base USDC
    const onlyExcludedStableClassAssets: IEarnNetworkAssets = {
      ...onlyExcludedAssets,
      tokens: [
        ...onlyExcludedAssets.tokens,
        {
          symbol: 'USDC',
          name: 'USD Coin',
          logoURI: '',
          type: 'stable',
          networks: [],
          addresses: [],
          isListed: true,
        },
        {
          symbol: 'USDT',
          name: 'Tether USD',
          logoURI: '',
          type: 'stable',
          networks: [],
          addresses: [],
          isListed: true,
        },
      ],
    };
    const stablecoinClassView = render(
      <EarnOffersDeposit
        symbol="USDT"
        networkId="evm--42161"
        offerKey="usdc|arb-morpho-1"
        assetPick={{ kind: 'class', assetClass: 'stable' }}
        networkAssets={onlyExcludedStableClassAssets}
      />,
    );
    act(() => {
      const preFilterClassResolver = Object.assign(() => 'ZEC', {
        isAuthoritative: true,
        walletFingerprint: 'zec-before-filter',
        filterMask: 0,
      });
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        preFilterClassResolver,
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ZEC',
        networkId: 'zec--0',
        address: '',
        isNative: true,
        isPicked: false,
        resolveDefaultPaySymbol: preFilterClassResolver,
      });
    });
    act(() => {
      const postFilterClassResolver = Object.assign(() => undefined, {
        isAuthoritative: true,
        walletFingerprint: 'only-test-500',
        filterMask: 3,
      });
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        postFilterClassResolver,
      );
      mockCurrentForm.payWith?.onTokenChange?.(undefined);
    });
    act(() => {
      mockCurrentForm.onAmountChange?.('25');
    });
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    fireEvent.click(screen.getByRole('button', { name: 'usdc|base-morpho-1' }));
    expect(mockCurrentForm.initialAmount).toBe('25');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDC');
    stablecoinClassView.unmount();

    // Case M (P2-R17-01 wide -> narrow resize when legacy protocols arrive before USDC contract address in assetTokens): Ethereum Morpho USDC with $1 ETH + $10 USDT preserves typed '5' USDT without misclassifying unresolved USDC address as native ETH
    const ethMorphoUsdcWide = {
      kind: 'protocol' as const,
      key: 'catalog:eth-morpho-usdc',
      apr: 4.8,
      isFixedRate: false,
      catalogOffer: {
        disable: false,
        token: {
          address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
          decimals: 6,
        },
      },
      item: {
        symbol: 'USDC',
        network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
        provider: {
          name: 'Morpho',
          vaultName: 'Morpho USDC',
          vault: '0x7777777777777777777777777777777777777777',
        },
      },
    };
    const ethMorphoUsdcNarrowNoCatalog = {
      kind: 'protocol' as const,
      key: 'legacy:eth-morpho-usdc',
      apr: 4.8,
      isFixedRate: false,
      item: ethMorphoUsdcWide.item,
    };
    const realEthResolver = jest
      .requireActual<typeof import('./earnRouter.utils')>('./earnRouter.utils')
      .createEarnDefaultPaySymbolResolver({
        groups: [
          {
            networkId: 'evm--1',
            accountId: 'acc-1',
            tokens: [
              {
                $key: 'evm--1-eth',
                symbol: 'ETH',
                name: 'Ethereum',
                address: '',
                decimals: 18,
                isNative: true,
                networkId: 'evm--1',
              },
              {
                $key: 'evm--1-usdt',
                symbol: 'USDT',
                name: 'Tether USD',
                address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
                decimals: 6,
                isNative: false,
                networkId: 'evm--1',
              },
            ],
            map: {
              'evm--1-eth': {
                balanceParsed: '0.0005',
                fiatValue: '1',
                price: '2000',
                currency: 'usd',
              },
              'evm--1-usdt': {
                balanceParsed: '10',
                fiatValue: '10',
                price: '1',
                currency: 'usd',
              },
            },
          },
        ] as never,
        payableSymbols: new Set(['eth', 'usdc', 'usdt']),
        isWalletLoaded: true,
      });
    const onAmountSpy = jest.fn();
    mockVisibleOffers = [ethMorphoUsdcWide] as unknown as typeof mockOffers;
    const wideAssets: IEarnNetworkAssets = {
      ...splitHoldingAssets,
      tokens: [
        {
          symbol: 'USDC',
          name: 'USD Coin',
          logoURI: '',
          type: 'stable',
          networks: [{ id: 'evm--1', name: 'Ethereum', logoURI: '' }],
          addresses: [],
          isListed: true,
        },
      ],
      offersBySymbol: new Map([['usdc', [ethMorphoUsdcWide as never]]]),
      heldNetworkIdsBySymbol: new Map([
        ['eth', ['evm--1']],
        ['usdt', ['evm--1']],
      ]),
      heldFiatBySymbol: new Map([
        ['eth', new Map([['evm--1', 1]])],
        ['usdt', new Map([['evm--1', 10]])],
      ]),
      resolveDefaultPaySymbol: realEthResolver,
    };
    const resizeDelayedAddressView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="catalog:eth-morpho-usdc"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--1' }}
        networkAssets={wideAssets}
        onAmountChange={onAmountSpy}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(realEthResolver);
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--1',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: realEthResolver,
      });
      mockCurrentForm.onAmountChange?.('5');
    });
    expect(onAmountSpy).toHaveBeenLastCalledWith('5');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');

    // Simulate narrow layout before assetTokens resolves USDC's contract address (no catalogOffer, addresses: [])
    mockVisibleOffers = [
      ethMorphoUsdcNarrowNoCatalog,
    ] as unknown as typeof mockOffers;
    const narrowDelayedAssets: IEarnNetworkAssets = {
      ...wideAssets,
      offersBySymbol: new Map([
        ['usdc', [ethMorphoUsdcNarrowNoCatalog as never]],
      ]),
    };
    resizeDelayedAddressView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="catalog:eth-morpho-usdc"
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--1' }}
        networkAssets={narrowDelayedAssets}
        onAmountChange={onAmountSpy}
      />,
    );
    expect(onAmountSpy.mock.calls).toEqual([['5']]);
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');
    resizeDelayedAddressView.unmount();

    // Case N (P2-R18-01 single-column 900 -> 375px & routesBeside=false 1200 -> 375px across 768px pickPill / isPhoneSheet breakpoints): preserves typed '5' USDT across container remounts
    mockVisibleOffers = [ethMorphoUsdcWide] as unknown as typeof mockOffers;
    mockIsPhoneSheet = false;
    const singleColBreakpointView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="catalog:eth-morpho-usdc"
        routesBeside={false}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--1' }}
        networkAssets={wideAssets}
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(realEthResolver);
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--1',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: realEthResolver,
      });
      mockCurrentForm.onAmountChange?.('5');
    });
    // Cross 768px: pickPill moves into form body and/or isPhoneSheet flips true while routesBeside stays false
    mockIsPhoneSheet = true;
    mockVisibleOffers = [
      ethMorphoUsdcNarrowNoCatalog,
    ] as unknown as typeof mockOffers;
    singleColBreakpointView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="catalog:eth-morpho-usdc"
        routesBeside={false}
        pickPill={<div data-testid="inline-pick-pill" />}
        assetPick={{ kind: 'token', symbol: 'USDC', networkId: 'evm--1' }}
        networkAssets={narrowDelayedAssets}
      />,
    );
    expect(mockCurrentForm.initialAmount).toBe('5');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');
    mockIsPhoneSheet = false;
    singleColBreakpointView.unmount();

    // Case O (P2-R18-02 external wallet A -> B -> A restore on narrow Morpho USDC when protocols & USDC address load before wallet A balances return): preserves '5' USDT draft until wallet balances settle
    const externalIdA = 'external--wc--test--a';
    const externalIdB = 'external--wc--test--b';
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'external',
        othersWalletAccountId: externalIdA,
      },
    });
    mockExternalOwnerToken = 'owner-a';
    mockVisibleOffers = [
      ethMorphoUsdcNarrowNoCatalog,
    ] as unknown as typeof mockOffers;
    const externalRestoreView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        realEthResolver,
        ethMorphoUsdcWide.catalogOffer.token,
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--1',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: realEthResolver,
      });
      mockCurrentForm.onAmountChange?.('5.00');
    });
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');

    // Switch to external wallet B
    act(() => {
      mockExternalOwnerToken = 'owner-b';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdB,
        },
      });
    });
    externalRestoreView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );

    // Switch back to external wallet A: protocols & USDC address are ready, but wallet A balances are still loading (isAuthoritative: false)
    act(() => {
      mockExternalOwnerToken = 'owner-a';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdA,
        },
      });
    });
    externalRestoreView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    expect(mockCurrentForm.initialAmount).toBe('5.00');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');

    // Child StakeSection reports USDC depositToken while wallet balances are not loaded yet (isAuthoritative: false)
    const pendingWalletResolver = Object.assign(() => undefined, {
      isAuthoritative: false,
      walletFingerprint: '',
      filterMask: 1,
    });
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        pendingWalletResolver,
        ethMorphoUsdcWide.catalogOffer.token,
      );
      mockCurrentForm.onAmountChange?.('5');
    });
    expect(mockCurrentForm.initialAmount).toBe('5');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');

    // Wallet A balances finish loading ($10 USDT): '5' USDT remains intact
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        realEthResolver,
        ethMorphoUsdcWide.catalogOffer.token,
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--1',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: realEthResolver,
      });
    });
    expect(mockCurrentForm.initialAmount).toBe('5');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');
    externalRestoreView.unmount();

    // Case P (R20-03 manually picking ETH then picking back held wallet-key USDT 'evm--1-usdt', typing '5', A -> B -> A after 120.1s where stale localDB cache reports unpicked ETH before fresh USDT arrives): preserves '5' USDT
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'external',
        othersWalletAccountId: externalIdA,
      },
    });
    mockExternalOwnerToken = 'owner-a';
    const pickedHeldRestoreView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--1-eth');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        address: '',
        isNative: true,
        isPicked: true,
        resolveDefaultPaySymbol: realEthResolver,
      });
    });
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--1-usdt');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--1',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        isNative: false,
        isPicked: true,
        resolveDefaultPaySymbol: realEthResolver,
      });
      mockCurrentForm.onAmountChange?.('5');
    });
    // Switch A -> B -> A after 120.1s: stale localDB cache reports unpicked ETH (isAuthoritative: false) while effectivePayKey is 'evm--1-usdt'
    act(() => {
      mockExternalOwnerToken = 'owner-b';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdB,
        },
      });
    });
    pickedHeldRestoreView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockExternalOwnerToken = 'owner-a';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdA,
        },
      });
    });
    pickedHeldRestoreView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        pendingWalletResolver,
        ethMorphoUsdcWide.catalogOffer.token,
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        address: '',
        isNative: true,
        isPicked: false,
        resolveDefaultPaySymbol: pendingWalletResolver,
      });
      mockCurrentForm.onAmountChange?.('5');
    });
    expect(mockCurrentForm.initialAmount).toBe('5');
    expect(mockCurrentForm.payWith?.selectedKey).toBe('evm--1-usdt');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');
    pickedHeldRestoreView.unmount();

    // Case Q (P1-R21-01 wallet A defaults to USDT, user manually picks held ETH 'evm--1-eth' with empty amount -> A -> B -> A where temporary cache only has unpicked USDT -> user types '1' -> B -> A where ETH 'evm--1-eth' is ready before mount): clears '1' instead of keeping '1 ETH'
    const crossCurrencyEditView = render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--1-eth');
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        address: '',
        isNative: true,
        isPicked: true,
        resolveDefaultPaySymbol: realEthResolver,
      });
    });
    // Step 2: A -> B -> A, temporary cache only has USDT (unpicked fallback while effectivePayKey is 'evm--1-eth')
    act(() => {
      mockExternalOwnerToken = 'owner-b';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdB,
        },
      });
    });
    crossCurrencyEditView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockExternalOwnerToken = 'owner-a';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdA,
        },
      });
    });
    crossCurrencyEditView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    const pendingUsdtResolver = Object.assign(() => 'USDT', {
      isAuthoritative: false,
      walletFingerprint: 'evm--1:usdt=10',
      filterMask: 3,
    });
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        pendingUsdtResolver,
        ethMorphoUsdcWide.catalogOffer.token,
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'USDT',
        networkId: 'evm--1',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        isNative: false,
        isPicked: false,
        resolveDefaultPaySymbol: pendingUsdtResolver,
      });
    });
    // Step 3: User types '1' while input box displays USDT
    act(() => {
      mockCurrentForm.onAmountChange?.('1');
    });
    // Step 4: B -> A again before previous fresh read settled, and ETH ('evm--1-eth') is now ready on mount
    act(() => {
      mockExternalOwnerToken = 'owner-b';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdB,
        },
      });
    });
    crossCurrencyEditView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    act(() => {
      mockExternalOwnerToken = 'owner-a';
      mockSelectorStore.set(selectedAccountsAtom(), {
        0: {
          ...defaultSelectedAccount(),
          walletId: 'external',
          othersWalletAccountId: externalIdA,
        },
      });
    });
    crossCurrencyEditView.rerender(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="legacy:eth-morpho-usdc"
      />,
    );
    expect(mockCurrentForm.payWith?.selectedKey).toBe('evm--1-eth');
    expect(mockCurrentForm.payWith?.initialAmountPaySymbol).toBe('USDT');
    act(() => {
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(
        realEthResolver,
        ethMorphoUsdcWide.catalogOffer.token,
      );
      mockCurrentForm.payWith?.onTokenChange?.({
        symbol: 'ETH',
        networkId: 'evm--1',
        address: '',
        isNative: true,
        isPicked: true,
        resolveDefaultPaySymbol: realEthResolver,
      });
    });
    expect(mockCurrentForm.initialAmount).toBeUndefined();
    crossCurrencyEditView.unmount();
  });
});

it('keeps the focused form mounted when the window crosses both breakpoints', () => {
  mockColumns = true;
  const draw = () => (
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
      pickPill={mockIsPhoneSheet ? <span>USDC</span> : undefined}
    />
  );
  const view = render(draw());
  act(() => mockCurrentForm.onAmountChange?.('5'));
  const form = screen.getByTestId('deposit-form');
  form.tabIndex = 0;
  form.focus();
  const mounts = mockFormMountCount;
  for (const [columns, phone] of [
    [false, false],
    [false, true],
    [true, false],
  ]) {
    mockColumns = columns;
    mockIsPhoneSheet = phone;
    view.rerender(draw());
    expect(mockFormMountCount).toBe(mounts);
    expect(document.activeElement).toBe(form);
  }
});

function selectHdAccount(name: string) {
  const indexedAccountId = `hd--wallet--${name}`;
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'hd--wallet',
      indexedAccountId,
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      indexedAccount: {
        walletId: 'hd--wallet',
        name,
        index: name === 'A' ? 0 : 1,
        idHash: indexedAccountId,
        id: indexedAccountId,
      },
    },
  });
}

it('restores the HD draft only for its indexed account', () => {
  mockUseExternalActive = true;
  platformEnv.isDesktop = true;
  selectHdAccount('A');
  const draw = () => (
    <EarnOffersDeposit symbol="USDC" networkId="evm--1" offerKey="a" />
  );
  const view = render(draw());
  act(() => mockCurrentForm.onAmountChange?.('2'));
  act(() =>
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'hd--wallet',
        indexedAccountId: 'hd--wallet--B',
      },
    }),
  );
  view.rerender(draw());
  expect(screen.queryByTestId('deposit-form')).toBeNull();
  act(() => selectHdAccount('B'));
  view.rerender(draw());
  expect(mockCurrentForm.initialAmount).toBeUndefined();
  act(() => mockCurrentForm.onAmountChange?.('1'));
  act(() => selectHdAccount('A'));
  view.rerender(draw());
  expect(mockCurrentForm.initialAmount).toBe('2');
});
it('sends the original payment currency and owner with the protocol details draft', async () => {
  mockColumns = true;
  render(
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
    />,
  );
  act(() => mockCurrentForm.payWith?.onSelectedKeyChange?.('evm--42161|USDT'));
  act(() => {
    mockCurrentForm.payWith?.onTokenChange?.({
      symbol: 'USDT',
      networkId: 'evm--42161',
      address: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
      isNative: false,
      isPicked: true,
    });
    mockCurrentForm.onAmountChange?.('5');
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
  });
  expect(mockPushProtocolDetails.mock.lastCall?.[1]).toMatchObject({
    amount: '5',
    initialAmountPaySymbol: 'USDT',
    draftAccountId: 'indexed-a',
    initialAmountPayAsset:
      'evm--42161|0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
  });
});

it.each(['confirmation', 'funded recovery'])(
  'keeps the automatic swap source during %s and rechecks the default on release',
  (phase) => {
    const networkId = 'evm--1';
    const eth = {
      $key: 'eth',
      symbol: 'ETH',
      name: 'Ethereum',
      address: '',
      networkId,
      decimals: 18,
      isNative: true,
    };
    const usdc = {
      $key: 'usdc',
      symbol: 'USDC',
      name: 'USD Coin',
      address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      networkId,
      decimals: 6,
      isNative: false,
    };
    const { createEarnDefaultPaySymbolResolver } =
      jest.requireActual<typeof import('./earnRouter.utils')>(
        './earnRouter.utils',
      );
    const report = (landed: boolean, isHeld = false) => {
      const resolver = createEarnDefaultPaySymbolResolver({
        groups: [
          {
            networkId,
            accountId: 'wallet-a',
            tokens: landed ? [eth, usdc] : [eth],
            map: {
              eth: {
                balance: landed ? '990000000000000000' : '1000000000000000000',
                balanceParsed: landed ? '0.99' : '1',
                fiatValue: landed ? '2970' : '3000',
                price: 3000,
              },
              usdc: {
                balance: '30000000',
                balanceParsed: '30',
                fiatValue: '30',
                price: 1,
              },
            },
          },
        ],
      });
      expect(
        resolver({
          depositSymbol: 'USDC',
          depositNetworkId: networkId,
          depositToken: usdc,
        }),
      ).toBe(landed ? 'USDC' : 'ETH');
      mockCurrentForm.payWith?.onDefaultPayResolverChange?.(resolver, usdc);
      mockCurrentForm.payWith?.onTokenChange?.({
        ...eth,
        isHeld,
        isPicked: false,
        resolveDefaultPaySymbol: resolver,
      });
    };
    mockVisibleOffers = [
      {
        ...mockOffers[0],
        item: {
          ...mockOffers[0].item,
          provider: {
            name: 'Morpho',
            vaultName: 'Morpho USDC',
            vault: '0x7777777777777777777777777777777777777777',
          },
        },
      },
    ];
    const onAmountChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId={networkId}
        offerKey="a"
        onAmountChange={onAmountChange}
      />,
    );
    act(() => report(false));
    act(() => mockCurrentForm.onAmountChange?.('0.01'));
    let finish: (() => void) | undefined;
    act(() => {
      if (phase === 'confirmation') finish = mockBeginRunning?.();
      report(false, true);
    });
    const mounts = mockFormMountCount;
    act(() => report(true, true));
    expect(mockFormMountCount).toBe(mounts);
    expect(onAmountChange).not.toHaveBeenCalledWith('');
    act(() => {
      finish?.();
      report(true);
    });
    expect(onAmountChange).toHaveBeenLastCalledWith('');
  },
);

it('keeps an automatic USDC draft bound to its original contract through account changes and mount echoes', async () => {
  mockColumns = true;
  mockUseExternalActive = true;
  platformEnv.isDesktop = true;
  selectHdAccount('A');
  const desktop = {
    ...mockOffers[0],
    key: 'protocol:usdc-a',
    catalogOffer: { disable: false },
  };
  mockHoldingFrame = [desktop];
  mockVisibleOffers = [{ ...mockOffers[0], key: 'evm--1-A-0xa' }];
  const draw = () => (
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey={desktop.key}
    />
  );
  const view = render(draw());
  const switchTo = (name: string) => {
    act(() => selectHdAccount(name));
    view.rerender(draw());
  };
  const address = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
  act(() => {
    mockCurrentForm.payWith?.onTokenChange?.({
      symbol: 'USDC',
      networkId: 'evm--42161',
      address,
      isNative: false,
      isPicked: false,
    });
    mockCurrentForm.onAmountChange?.('5.00');
  });
  switchTo('B');
  expect(mockCurrentForm.initialAmount).toBeUndefined();
  switchTo('A');
  expect(mockCurrentForm.payWith?.selectedKey).toBeUndefined();
  const original = `evm--42161|${address.toLowerCase()}`;
  expect(mockCurrentForm.payWith?.initialAmountPayAsset).toBe(original);
  act(() => {
    mockCurrentForm.payWith?.onTokenChange?.({
      symbol: 'USDC',
      networkId: 'evm--1',
      address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      isNative: false,
      isPicked: false,
    });
    mockCurrentForm.onAmountChange?.('5');
  });
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'details-protocol:usdc-a' }),
    );
  });
  expect(mockPushProtocolDetails.mock.lastCall?.[1]).toMatchObject({
    amount: '5',
    initialAmountPayAsset: original,
  });
  switchTo('B');
  switchTo('A');
  expect(mockCurrentForm.payWith?.initialAmountPayAsset).toBe(original);
  mockIsPhoneSheet = true;
  view.rerender(draw());
  expect(mockCurrentForm.catalogProtocol).toBeUndefined();
  expect(mockCurrentForm.initialAmount).toBe('5');
  expect(mockCurrentForm.payWith?.initialAmountPayAsset).toBe(original);
});

it('sends the confirmed direct deposit asset to details without picking a wallet token', async () => {
  mockColumns = true;
  render(
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
    />,
  );
  const directAsset = 'evm--1|0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  act(() => {
    mockCurrentForm.payWith?.onTokenChange?.(undefined, directAsset);
    mockCurrentForm.onAmountChange?.('5');
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
  });
  expect(mockPushProtocolDetails.mock.lastCall?.[1]).toMatchObject({
    amount: '5',
    initialAmountPaySymbol: 'USDC',
    draftAccountId: 'indexed-a',
    initialAmountPayAsset: directAsset,
  });
});

it('drops a pending details navigation when a direct asset becomes unresolved', async () => {
  mockColumns = true;
  render(
    <EarnOffersDeposit
      routesBeside
      symbol="USDC"
      networkId="evm--1"
      offerKey="a"
    />,
  );
  act(() => {
    mockCurrentForm.payWith?.onTokenChange?.(
      undefined,
      'evm--1|0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    );
    mockCurrentForm.onAmountChange?.('5');
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'details-a' }));
    mockCurrentForm.payWith?.onTokenChange?.(undefined);
  });
  expect(mockPushProtocolDetails).not.toHaveBeenCalled();
});
