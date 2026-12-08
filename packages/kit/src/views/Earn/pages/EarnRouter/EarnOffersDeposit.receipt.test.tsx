/** @jest-environment jsdom */

import { StrictMode, createContext, useContext } from 'react';
import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnOutcomeCarryContext } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';

import { EarnOffersDeposit } from './EarnOffersDeposit';

import type { IEarnDepositDoneInfo } from './EarnDepositDone';

const mockOnDeposited = jest.fn<
  void,
  [string, IEarnDepositDoneInfo, (() => boolean)?]
>();
const mockSelectorStore = createStore();
let mockCurrentForm: {
  footerActionOverride?: { disabled?: boolean; allowStatusQuery?: boolean };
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
    selectedKey?: string;
    onSelectedKeyChange?: (key: string | undefined) => void;
    onTokenChange?: (token?: {
      symbol: string;
      networkId?: string;
      isPicked: boolean;
    }) => void;
  };
} = {};
let mockExternalOwnerToken: string | undefined;
let mockUseExternalActive = false;
const mockPopStack = jest.fn();
const mockPushProtocolDetails = jest.fn();
let mockCarry: {
  current?: { label: string; values: { main: string }[] };
} | null = null;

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

let mockVisibleOffers = mockOffers;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<typeof import('@onekeyhq/shared/src/platformEnv')>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isDesktop: true,
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Accordion = {
    Item: Box,
    Trigger: Box,
    Content: Box,
    HeightAnimator: Box,
  };
  return {
    Accordion,
    Icon: Box,
    ScrollView: Box,
    SizableText: Box,
    Skeleton: Box,
    Spinner: Box,
    XStack: Box,
    YStack: Box,
    ANIMATE_ONLY_OPACITY: [],
    useMedia: () => ({ gtLg: false }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: mockPopStack }),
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
jest.mock('../../hooks/useEarnSelectorRevision', () =>
  jest.requireActual<
    typeof import('../../hooks/useEarnSelectorRevision.desktop')
  >('../../hooks/useEarnSelectorRevision.desktop'),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnPortfolioInvestmentsAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/utils/earnUtils', () => ({
  __esModule: true,
  default: {
    isPendleProvider: () => false,
    isProtocolExecutedStake: jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/earnUtils')
    >('@onekeyhq/shared/src/utils/earnUtils').default.isProtocolExecutedStake,
    shouldSendEarnProtocolVault: () => true,
  },
}));
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: createContext(''),
}));
jest.mock('../../../Staking/components/UniversalStake', () => ({
  ProtocolSwitchRow: () => null,
}));
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => ({
  EarnFormCompactContext: createContext(false),
  EarnFormOffersInlineContext: createContext(false),
  EarnFormSwitchingContext: createContext(false),
  EarnOutcomeCarryContext: createContext(undefined),
}));
jest.mock(
  '../../../Staking/components/UniversalStake/earnOutcomePreviewStore',
  () => ({ endEarnOutcomePreview: jest.fn(), previewEarnOutcome: jest.fn() }),
);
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
      mockCarry = useContext(EarnOutcomeCarryContext);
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
  useEarnDesktopHomeCopy: () => ({}),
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
jest.mock('../../utils/earnListMotion', () => ({
  LIST_PICK_APPLY_MS: 0,
  getListHeightTransition: () => ({}),
  getListRowMotion: () => ({}),
}));
jest.mock('../../utils/portfolioAccountScope', () => ({
  earnPortfolioDataScope: () => '',
}));
jest.mock('../EarnAssetSelect/earnAssetClassLabel', () => ({
  getEarnAssetClassLabel: () => '',
}));
jest.mock('../EarnAssetSelect/EarnAssetLogos', () => ({
  EarnAssetLogos: () => null,
}));
jest.mock('../EarnAssetSelect/earnAssetSelect.utils', () => ({
  scopeAssetSelectTokens: () => [],
}));
jest.mock('./earnFirstFrameCache', () => ({
  buildOffersFirstFrameKey: () => '',
  readFirstFrame: () => undefined,
}));
jest.mock('./EarnOfferFacts', () => ({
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
jest.mock('./EarnOfferOptionCard', () => ({
  EARN_OFFER_OPTION_HEIGHT: 64,
  EarnOfferOptionCard: ({
    offer,
    onSelect,
    facts,
    payRoute,
  }: {
    offer: (typeof mockOffers)[number];
    onSelect: (offer: (typeof mockOffers)[number]) => void;
    facts?: ReactNode;
    payRoute?: string;
  }) => (
    <div data-testid={`offer-card-${offer.key}`} data-pay-route={payRoute}>
      <button type="button" onClick={() => onSelect(offer)}>
        {offer.key}
      </button>
      {facts}
    </div>
  ),
}));
jest.mock('./earnRouter.utils', () => ({ BETTER_RATE_MIN_GAIN: 1 }));
jest.mock('./earnRouterModalSize', () => ({
  EARN_OFFER_ROUTES_COLUMN_WIDTH: 500,
}));
jest.mock('./EarnRouterOffer', () => ({
  buildOfferRowProps: () => ({}),
  getOfferSymbol: (offer: (typeof mockOffers)[number]) => offer.item.symbol,
  getOfferTarget: (offer: (typeof mockOffers)[number]) =>
    `${offer.item.provider.name} ${offer.item.provider.vaultName}`,
  getOfferLogo: (offer: (typeof mockOffers)[number]) => `${offer.key}.png`,
  useEarnRouterOffers: () => ({ offers: mockVisibleOffers, isLoaded: true }),
}));
jest.mock('./useEarnNetworkAssets', () => ({
  ...jest.requireActual<typeof import('./useEarnNetworkAssets')>(
    './useEarnNetworkAssets',
  ),
  getOfferNetwork: () => ({}),
  getOfferNetworkId: () => 'evm--1',
}));
jest.mock('./useEscapeFoldsList', () => ({
  useEscapeFoldsList: () => undefined,
}));
jest.mock('./warmEarnDepositFormData', () => ({
  warmEarnDepositFormData: jest.fn(),
}));

beforeEach(() => {
  mockOnDeposited.mockReset();
  mockPopStack.mockReset();
  mockPushProtocolDetails.mockReset();
  mockCurrentForm = {};
  mockExternalOwnerToken = undefined;
  mockUseExternalActive = false;
  mockCarry = null;
  mockVisibleOffers = mockOffers;
  platformEnv.isDesktop = true;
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

it.each(['switcher', 'routes'] as const)(
  'asks for an explicit first choice when the linked desktop offer is missing in %s',
  (offersLayout) => {
    mockVisibleOffers = [mockOffers[1]];
    const onOfferChange = jest.fn();
    render(
      <EarnOffersDeposit
        symbol="USDC"
        networkId="evm--1"
        offerKey="a"
        offersLayout={offersLayout}
        onOfferChange={onOfferChange}
      />,
    );
    expect(screen.getByText('defi.select_protocol')).toBeTruthy();
    expect(onOfferChange).not.toHaveBeenCalled();
    expect(mockCurrentForm.onAmountChange).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'b' }));
    expect(onOfferChange).toHaveBeenCalledWith('b');
    expect(mockCurrentForm.onAmountChange).toBeDefined();
  },
);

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
  ['USDC', 'evm--1', null],
  ['USDT', 'evm--1', 'swap'],
  ['USDC', 'evm--56', 'bridge'],
  ['USDT', 'evm--56', 'bridge'],
] as const)(
  'only labels available desktop funding routes for %s on %s',
  (symbol, networkId, expectedRoute) => {
    const [first, second] = mockOffers;
    mockVisibleOffers = [
      {
        ...first,
        item: {
          ...first.item,
          provider: { ...first.item.provider, name: 'Unitas' },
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
    expect(
      screen.getByTestId('offer-card-a').getAttribute('data-pay-route'),
    ).toBeNull();
    expect(
      screen.getByTestId('offer-card-b').getAttribute('data-pay-route'),
    ).toBe(expectedRoute);
  },
);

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

it('keeps the existing non-desktop no-amount behavior', () => {
  platformEnv.isDesktop = false;
  render(
    <EarnOffersDeposit
      symbol="USDC"
      networkId="evm--1"
      onDeposited={mockOnDeposited}
    />,
  );
  act(() => mockCurrentForm.onAmountChange?.('2'));
  act(() => mockCurrentForm.onDeposited?.());
  expect(mockOnDeposited).toHaveBeenCalledWith(
    '2',
    expect.objectContaining({ amount: '2' }),
    undefined,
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
