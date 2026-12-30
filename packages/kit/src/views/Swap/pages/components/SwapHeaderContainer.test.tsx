/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import { EPageType } from '@onekeyhq/components';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapTabSelection } from '../../hooks/useSwapTabSelection';
import { getSwapTopTabType } from '../../utils/swapTypeUtils';

import SwapHeaderContainer from './SwapHeaderContainer';

type IStockKLineVisibilityCase = {
  label: string;
  desktop: boolean;
  native: boolean;
  modal: boolean;
  type: ESwapTabSwitchType;
  extensionSurface?: 'expanded' | 'popup' | 'side panel';
  source?: ESwapSource;
  hideKLine?: boolean;
};

const mockSwapTypeSwitchAction = jest.fn<
  Promise<ISwapToken | undefined>,
  [
    ESwapTabSwitchType,
    string | undefined,
    (
      | {
          carryTargetToken?: boolean;
          proSupportedNetworkIds?: ReadonlySet<string>;
          stableTokenKeys?: ReadonlySet<string>;
        }
      | undefined
    ),
  ]
>();
const mockUpdateSelectedAccountNetwork = jest.fn<Promise<void>, [unknown]>();
const mockSetParams = jest.fn();
const mockSwapProTokenCarryOptions = {
  proSupportedNetworkIds: new Set(['evm--1']),
  stableTokenKeys: new Set<string>(),
};
const mockFromToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '',
  symbol: 'BNB',
  decimals: 18,
  isNative: true,
};
const mockProToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xuni',
  symbol: 'UNI',
  decimals: 18,
  isNative: false,
};
let mockAccountNetworkId = mockProToken.networkId;
let mockSwapTypeSwitch: ESwapTabSwitchType = ESwapTabSwitchType.LIMIT;
let mockWindowControlsOffset = 0;
let mockWideLayout = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Container = ({
    children,
    ml,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    ml?: number;
    onPress?: () => void;
    testID?: string;
  }) =>
    createElement(
      onPress ? 'button' : 'div',
      {
        'data-testid': testID,
        'data-margin': ml,
        onClick: onPress,
      },
      children,
    );
  return {
    EPageType: { modal: 'modal' },
    SegmentControl: ({
      options,
      onChange,
    }: {
      options?: Array<{
        label: ReactNode;
        testID?: string;
        value: string | number;
      }>;
      onChange?: (value: string | number) => void;
    }) =>
      createElement(
        'div',
        null,
        options?.map((option) =>
          createElement(
            'button',
            {
              key: String(option.value),
              'data-testid': option.testID,
              onClick: () => onChange?.(option.value),
            },
            option.label,
          ),
        ),
      ),
    SizableText: Container,
    Stack: Container,
    XStack: Container,
    useMedia: () => ({ gtLg: mockWideLayout }),
  };
});
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({
  ScrollableFilterBar: ({ children }: { children?: ReactNode }) => children,
  useScrollableFilterBar: () => ({ handleItemLayout: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ setParams: mockSetParams }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useWindowControlsLeadingMargin', () => ({
  useWindowControlsLeadingMargin: ({ enabled }: { enabled?: boolean }) => ({
    ref: { current: null },
    onLayout: () => {},
    margin: enabled ? mockWindowControlsOffset : 0,
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({
    useAccountSelectorActions: () => ({
      current: {
        updateSelectedAccountNetwork: mockUpdateSelectedAccountNetwork,
      },
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapActions: () => ({
    current: { swapTypeSwitchAction: mockSwapTypeSwitchAction },
  }),
  useSwapProSelectTokenAtom: () => [mockProToken],
  useSwapSelectFromTokenAtom: () => [mockFromToken],
  useSwapTypeSwitchAtom: () => [mockSwapTypeSwitch],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/swap', () => ({
  useSwapProJumpTokenAtom: () => [{ token: undefined }],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    swap: {
      swapPro: { enterSwapPro: jest.fn() },
      tradeCategorySwitch: { tradeCategorySwitch: jest.fn() },
    },
  },
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({ networkId: mockAccountNetworkId }),
}));
jest.mock('../../hooks/useSwapProTokenCarry', () => ({
  useSwapProTokenCarryOptions: () => mockSwapProTokenCarryOptions,
}));
const mockMarkTwapEntry = jest.fn();
jest.mock('./SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryTradeAgainHandler: () => ({
    twapEntry: { mark: mockMarkTwapEntry },
  }),
}));
jest.mock('./SwapHeaderRightActionContainer', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return ({
    storeName,
    hideKLine,
  }: {
    storeName?: EJotaiContextStoreNames;
    hideKLine?: boolean;
  }) =>
    createElement('div', {
      'data-testid': 'swap-header-right-actions',
      'data-store': storeName,
      'data-hide-kline': String(Boolean(hideKLine)),
    });
});

const wethToken = {
  ...mockProToken,
  contractAddress: '0xweth',
  symbol: 'WETH',
};

function TradeHeader({
  tab,
  toToken,
}: {
  tab?: ESwapTabSwitchType;
  toToken?: ISwapToken;
}) {
  const swapTabSelectionRef = useSwapTabSelection(
    mockSwapTypeSwitch,
    wethToken,
    toToken,
  );
  // In the expanded extension each form mounts its own header.
  const formKey = mockWideLayout
    ? getSwapTopTabType(mockSwapTypeSwitch)
    : undefined;
  return (
    <SwapHeaderContainer
      key={formKey}
      swapTabSelectionRef={swapTabSelectionRef}
      storeName={EJotaiContextStoreNames.swap}
      defaultSwapType={tab}
      showSwapPro={platformEnv.isNative}
      hideRightActions
    />
  );
}

describe('SwapHeaderContainer', () => {
  beforeEach(() => {
    platformEnv.isNative = true;
    jest.clearAllMocks();
    mockAccountNetworkId = mockProToken.networkId;
    mockSwapTypeSwitch = ESwapTabSwitchType.LIMIT;
    mockSwapTypeSwitchAction.mockResolvedValue(mockFromToken);
    mockUpdateSelectedAccountNetwork.mockResolvedValue(undefined);
  });

  afterEach(() => {
    platformEnv.isNative = false;
    mockWideLayout = false;
  });

  it('defaults to Market when a new Trade instance opens on Stocks', () => {
    mockSwapTypeSwitch = ESwapTabSwitchType.LIMIT;
    const previous = render(<TradeHeader />);
    previous.unmount();
    mockSwapTypeSwitch = ESwapTabSwitchType.STOCK;
    const view = render(<TradeHeader />);
    fireEvent.click(view.getByTestId('swap-type-tab-swap'));
    expect(mockSetParams).toHaveBeenCalledWith({
      tab: 'swap',
      swapPrefill: undefined,
    });
    expect(mockSwapTypeSwitchAction.mock.calls.at(-1)?.[0]).toBe(
      ESwapTabSwitchType.SWAP,
    );
  });

  it.each([
    [ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.SWAP],
    [ESwapTabSwitchType.SWAP, ESwapTabSwitchType.LIMIT],
  ])('honors an explicit %s entry over %s', async (requested, current) => {
    mockSwapTypeSwitch = current;
    render(<TradeHeader tab={requested} />);
    await waitFor(() =>
      expect(mockSwapTypeSwitchAction).toHaveBeenCalledWith(
        requested,
        mockFromToken.networkId,
      ),
    );
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it.each([
    ['native', ESwapTabSwitchType.STOCK],
    ['native', ESwapTabSwitchType.TWAP],
    ['expanded extension', ESwapTabSwitchType.STOCK],
    ['expanded extension', ESwapTabSwitchType.TWAP],
  ] as const)(
    'returns to the last Trade order type on %s after %s with empty amounts',
    (layout, otherTab) => {
      const { SWAP, LIMIT } = ESwapTabSwitchType;
      mockWideLayout = layout === 'expanded extension';
      platformEnv.isNative = !mockWideLayout;
      const header = (tab?: ESwapTabSwitchType) => (
        <TradeHeader tab={tab} toToken={mockProToken} />
      );
      mockSwapTypeSwitch = SWAP;
      const view = render(header());
      const press = (tab: ESwapTabSwitchType) =>
        fireEvent.click(view.getByTestId(`swap-type-tab-${tab}`));

      mockSwapTypeSwitch = LIMIT;
      view.rerender(header(LIMIT));
      press(otherTab);
      mockSwapTypeSwitch = otherTab;
      view.rerender(header(otherTab));
      press(SWAP);
      expect(mockSetParams).toHaveBeenLastCalledWith({
        tab: 'limit',
        swapPrefill: undefined,
      });
      expect(mockSwapTypeSwitchAction.mock.calls.at(-1)?.[0]).toBe(LIMIT);
      expect(mockSwapTypeSwitchAction.mock.calls.at(-1)?.[2]).toMatchObject({
        recalledLimitPair: { fromToken: wethToken, toToken: mockProToken },
      });

      // A new selection or an explicit Market entry supersedes Limit.
      mockSwapTypeSwitch = SWAP;
      view.rerender(header(SWAP));
      press(otherTab);
      mockSwapTypeSwitch = otherTab;
      view.rerender(header(otherTab));
      press(SWAP);
      expect(mockSetParams).toHaveBeenLastCalledWith({
        tab: 'swap',
        swapPrefill: undefined,
      });
      expect(mockSwapTypeSwitchAction.mock.calls.at(-1)?.[0]).toBe(SWAP);
      expect(
        mockSwapTypeSwitchAction.mock.calls.at(-1)?.[2],
      ).not.toHaveProperty('recalledLimitPair');
    },
  );

  it('does not bring a cleared Limit pair back from Stocks', () => {
    mockSwapTypeSwitch = ESwapTabSwitchType.LIMIT;
    const view = render(<TradeHeader toToken={mockProToken} />);
    view.rerender(<TradeHeader />);
    mockSwapTypeSwitch = ESwapTabSwitchType.STOCK;
    view.rerender(<TradeHeader tab={mockSwapTypeSwitch} />);
    fireEvent.click(view.getByTestId('swap-type-tab-swap'));
    expect(mockSwapTypeSwitchAction.mock.calls.at(-1)?.[2]).not.toHaveProperty(
      'recalledLimitPair',
    );
  });

  it('keeps Limit when the active Swap & Bridge tab is pressed again', () => {
    mockSwapTypeSwitch = ESwapTabSwitchType.LIMIT;
    const view = render(<TradeHeader />);
    fireEvent.click(view.getByTestId('swap-type-tab-swap'));
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(mockSwapTypeSwitchAction).not.toHaveBeenCalled();
  });

  it('attributes a manual TWAP switch only after the tab is pressed', () => {
    const { getByTestId } = render(<SwapHeaderContainer hideRightActions />);
    expect(mockMarkTwapEntry).not.toHaveBeenCalled();
    fireEvent.click(getByTestId(`swap-type-tab-${ESwapTabSwitchType.TWAP}`));
    expect(mockMarkTwapEntry).toHaveBeenCalledWith('tab');
  });

  it.each([ESwapSource.WALLET_HOME_TOKEN_LIST, ESwapSource.TOKEN_DETAIL])(
    'leaves imported asset defaults to the init owner for %s',
    async (enterFrom) => {
      jest.clearAllMocks();
      jest.useFakeTimers();
      try {
        const view = render(
          <SwapHeaderContainer
            pageType={EPageType.modal}
            defaultSwapType={ESwapTabSwitchType.SWAP}
            enterFrom={enterFrom}
          />,
        );
        await act(async () => {
          jest.advanceTimersByTime(100);
        });
        expect(mockSwapTypeSwitchAction).not.toHaveBeenCalled();
        view.unmount();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('keeps the seeded Market Stock modal out of default type initialization', async () => {
    jest.useFakeTimers();
    try {
      const view = render(
        <SwapHeaderContainer
          storeName={EJotaiContextStoreNames.swapModal}
          pageType={EPageType.modal}
          defaultSwapType={ESwapTabSwitchType.STOCK}
          enterFrom={ESwapSource.MARKET}
          showSwapPro
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(mockSwapTypeSwitchAction).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('still initializes the default type for an ordinary Stock modal', async () => {
    jest.useFakeTimers();
    try {
      const view = render(
        <SwapHeaderContainer
          pageType={EPageType.modal}
          defaultSwapType={ESwapTabSwitchType.STOCK}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(mockSwapTypeSwitchAction).toHaveBeenCalledWith(
        ESwapTabSwitchType.STOCK,
        mockFromToken.networkId,
      );
      view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['native tabs', true, false, ESwapTabSwitchType.SWAP],
    ['native Market', true, true, ESwapTabSwitchType.SWAP],
    ['desktop Market Limit', false, true, ESwapTabSwitchType.LIMIT],
  ] as const)(
    'shows the available Trade actions for %s',
    (_, native, filtered, type) => {
      platformEnv.isNative = native;
      mockSwapTypeSwitch = type;
      const onSwapTypeSwitch = jest.fn();
      const view = render(
        <SwapHeaderContainer
          pageType={EPageType.modal}
          showSwapPro={native}
          hideStockAndProTabs={filtered}
          onSwapTypeSwitch={onSwapTypeSwitch}
        />,
      );
      const {
        perps_token_selector_stocks: stocks,
        swap_twap__title: twap,
        swap_history_title: swap,
      } = ETranslations;
      expect(Boolean(view.queryByText(stocks))).toBe(!filtered);
      expect(Boolean(view.queryByText(twap))).toBe(!filtered);
      expect(view.getByText(swap)).toBeTruthy();
      expect(view.getByTestId('swap-header-right-actions')).toBeTruthy();
      const button = view.queryByRole('button', { name: swap });
      expect(Boolean(button)).toBe(!native || !filtered);
      if (type === ESwapTabSwitchType.LIMIT) {
        fireEvent.click(view.getByRole('button', { name: swap }));
        expect(onSwapTypeSwitch).toHaveBeenCalledWith(ESwapTabSwitchType.SWAP);
      }
    },
  );

  it('leaves a single-purpose desktop swap with its title and no Limit tab', () => {
    platformEnv.isNative = false;
    mockSwapTypeSwitch = ESwapTabSwitchType.SWAP;
    const view = render(
      <SwapHeaderContainer
        pageType={EPageType.modal}
        showSwapPro={false}
        hideStockAndProTabs
        swapBridgeOnly
      />,
    );
    expect(view.getByText(ETranslations.swap_history_title)).toBeTruthy();
    expect(view.queryByText(ETranslations.swap_page_limit)).toBeNull();
    expect(
      view.queryByText(ETranslations.perps_token_selector_stocks),
    ).toBeNull();
    expect(
      view.queryByRole('button', { name: ETranslations.swap_history_title }),
    ).toBeNull();
    expect(view.getByTestId('swap-header-right-actions')).toBeTruthy();
  });

  it.each([true, false])(
    'forwards the Market store through the header (single: %s)',
    (singleSwapBridgeTab) => {
      const view = render(
        <SwapHeaderContainer
          storeName={EJotaiContextStoreNames.marketSwap}
          singleSwapBridgeTab={singleSwapBridgeTab}
        />,
      );
      expect(
        view
          .getByTestId('swap-header-right-actions')
          .getAttribute('data-store'),
      ).toBe(EJotaiContextStoreNames.marketSwap);
    },
  );

  it.each([
    { label: 'wallet home', source: ESwapSource.WALLET_HOME },
    { label: 'wallet token', source: ESwapSource.WALLET_HOME_TOKEN_LIST },
    { label: 'token details', source: ESwapSource.TOKEN_DETAIL },
    { label: 'market', source: ESwapSource.MARKET },
    { label: 'no source', source: undefined },
  ])('hides Stock K-line in the Desktop modal from $label', ({ source }) => {
    const originalDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    platformEnv.isNative = false;
    mockSwapTypeSwitch = ESwapTabSwitchType.STOCK;
    try {
      const { getByTestId } = render(
        <SwapHeaderContainer pageType={EPageType.modal} enterFrom={source} />,
      );
      expect(
        getByTestId('swap-header-right-actions').getAttribute(
          'data-hide-kline',
        ),
      ).toBe('true');
    } finally {
      platformEnv.isDesktop = originalDesktop;
    }
  });

  it.each<IStockKLineVisibilityCase>([
    {
      label: 'Desktop modal Swap',
      desktop: true,
      native: false,
      modal: true,
      type: ESwapTabSwitchType.SWAP,
    },
    {
      label: 'Desktop modal Limit',
      desktop: true,
      native: false,
      modal: true,
      type: ESwapTabSwitchType.LIMIT,
    },
    {
      label: 'Desktop Stock page',
      desktop: true,
      native: false,
      modal: false,
      type: ESwapTabSwitchType.STOCK,
    },
    {
      label: 'native Stock modal from Market',
      desktop: false,
      native: true,
      modal: true,
      type: ESwapTabSwitchType.STOCK,
      source: ESwapSource.MARKET,
      hideKLine: true,
    },
    {
      label: 'native Stock modal from Wallet Home',
      desktop: false,
      native: true,
      modal: true,
      type: ESwapTabSwitchType.STOCK,
      source: ESwapSource.WALLET_HOME,
    },
    {
      label: 'native Swap modal from Market',
      desktop: false,
      native: true,
      modal: true,
      type: ESwapTabSwitchType.SWAP,
      source: ESwapSource.MARKET,
    },
    {
      label: 'native Stock page',
      desktop: false,
      native: true,
      modal: false,
      type: ESwapTabSwitchType.STOCK,
    },
    {
      label: 'web Stock modal',
      desktop: false,
      native: false,
      modal: true,
      type: ESwapTabSwitchType.STOCK,
    },
    {
      label: 'expanded Extension Stock modal from Wallet Home',
      desktop: false,
      native: false,
      extensionSurface: 'expanded',
      modal: true,
      type: ESwapTabSwitchType.STOCK,
      source: ESwapSource.WALLET_HOME,
      hideKLine: true,
    },
    {
      label: 'expanded Extension Stock modal from a Wallet Home token row',
      desktop: false,
      native: false,
      extensionSurface: 'expanded',
      modal: true,
      type: ESwapTabSwitchType.STOCK,
      source: ESwapSource.WALLET_HOME_TOKEN_LIST,
      hideKLine: true,
    },
    ...[ESwapTabSwitchType.SWAP, ESwapTabSwitchType.LIMIT].map(
      (type): IStockKLineVisibilityCase => ({
        label: `expanded Extension ${type} modal`,
        desktop: false,
        native: false,
        extensionSurface: 'expanded',
        modal: true,
        type,
      }),
    ),
    {
      label: 'expanded Extension Stock page',
      desktop: false,
      native: false,
      extensionSurface: 'expanded',
      modal: false,
      type: ESwapTabSwitchType.STOCK,
    },
    ...(['popup', 'side panel'] as const).map(
      (extensionSurface): IStockKLineVisibilityCase => ({
        label: `Extension ${extensionSurface} Stock modal`,
        desktop: false,
        native: false,
        extensionSurface,
        modal: true,
        type: ESwapTabSwitchType.STOCK,
      }),
    ),
  ])(
    'sets K-line visibility for $label',
    ({
      desktop,
      native,
      extensionSurface,
      modal,
      type,
      source,
      hideKLine = false,
    }) => {
      const originalDesktop = platformEnv.isDesktop;
      const restoreExtension = [
        jest.replaceProperty(platformEnv, 'isExtension', !!extensionSurface),
        jest.replaceProperty(
          platformEnv,
          'isExtensionUiExpandTab',
          extensionSurface === 'expanded',
        ),
        jest.replaceProperty(
          platformEnv,
          'isExtensionUiPopup',
          extensionSurface === 'popup',
        ),
        jest.replaceProperty(
          platformEnv,
          'isExtensionUiSidePanel',
          extensionSurface === 'side panel',
        ),
      ];
      platformEnv.isDesktop = desktop;
      platformEnv.isNative = native;
      mockSwapTypeSwitch = type;
      try {
        const { getByTestId } = render(
          <SwapHeaderContainer
            pageType={modal ? EPageType.modal : undefined}
            enterFrom={source}
          />,
        );
        expect(
          getByTestId('swap-header-right-actions').getAttribute(
            'data-hide-kline',
          ),
        ).toBe(String(hideKLine));
      } finally {
        platformEnv.isDesktop = originalDesktop;
        restoreExtension.forEach((property) => property.restore());
      }
    },
  );

  it('leaves the Pro owner before synchronizing the restored Swap network', async () => {
    let resolveTypeSwitch: ((token?: ISwapToken) => void) | undefined;
    mockSwapTypeSwitchAction.mockImplementation(
      () =>
        new Promise<ISwapToken | undefined>((resolve) => {
          resolveTypeSwitch = resolve;
        }),
    );
    const { getByTestId } = render(
      <SwapHeaderContainer showSwapPro hideRightActions />,
    );

    fireEvent.click(getByTestId(`swap-type-tab-${ESwapTabSwitchType.SWAP}`));

    expect(mockSwapTypeSwitchAction).toHaveBeenCalledWith(
      ESwapTabSwitchType.SWAP,
      mockFromToken.networkId,
      {
        carryTargetToken: true,
        ...mockSwapProTokenCarryOptions,
      },
    );
    expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalled();

    await act(async () => {
      resolveTypeSwitch?.(mockFromToken);
    });

    await waitFor(() => {
      expect(mockUpdateSelectedAccountNetwork).toHaveBeenCalledWith({
        num: 0,
        networkId: mockFromToken.networkId,
        reason: 'swapTypeNetworkSync',
      });
    });
  });

  it('syncs the account to the settled Swap fromToken after a Pro target remap', async () => {
    mockAccountNetworkId = mockFromToken.networkId;
    mockSwapTypeSwitchAction.mockResolvedValue(mockProToken);
    const { getByTestId } = render(
      <SwapHeaderContainer showSwapPro hideRightActions />,
    );

    fireEvent.click(getByTestId(`swap-type-tab-${ESwapTabSwitchType.SWAP}`));

    await waitFor(() => {
      expect(mockUpdateSelectedAccountNetwork).toHaveBeenCalledWith({
        num: 0,
        networkId: mockProToken.networkId,
        reason: 'swapTypeNetworkSync',
      });
    });
    expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalledWith({
      num: 0,
      networkId: mockFromToken.networkId,
      reason: 'swapTypeNetworkSync',
    });
  });

  it.each([
    ['the Trade tab page', undefined, 60],
    ['a modal', EPageType.modal, 0],
  ] as const)(
    'keeps the tabs clear of the iPadOS window controls on %s',
    (_, pageType, margin) => {
      mockWindowControlsOffset = 60;
      try {
        const { container } = render(
          <SwapHeaderContainer pageType={pageType} showSwapPro />,
        );
        // OK-68728: only the tabs move; the row itself stays measurable.
        const offsetNodes = container.querySelectorAll('[data-margin]');
        expect(offsetNodes).toHaveLength(1);
        expect(offsetNodes[0].getAttribute('data-margin')).toBe(String(margin));
        expect(
          offsetNodes[0].querySelector(
            `[data-testid="swap-type-tab-${ESwapTabSwitchType.SWAP}"]`,
          ),
        ).toBeTruthy();
      } finally {
        mockWindowControlsOffset = 0;
      }
    },
  );

  it('notifies the content before switching the active Swap type', () => {
    const onSwapTypeSwitch = jest.fn();
    const { getByTestId } = render(
      <SwapHeaderContainer
        showSwapPro
        hideRightActions
        onSwapTypeSwitch={onSwapTypeSwitch}
      />,
    );

    fireEvent.click(getByTestId(`swap-type-tab-${ESwapTabSwitchType.SWAP}`));

    expect(onSwapTypeSwitch).toHaveBeenCalledWith(ESwapTabSwitchType.SWAP);
  });

  it('hides the Swap & Bridge title in the Market embedded header', () => {
    const { getByTestId, queryByText } = render(
      <SwapHeaderContainer
        singleSwapBridgeTab
        enterFrom={ESwapSource.MARKET}
      />,
    );

    // OK-62956: the Market detail trade panel keeps only the right actions.
    expect(queryByText(ETranslations.swap_history_title)).toBeNull();
    expect(getByTestId('swap-header-right-actions')).toBeTruthy();
  });

  it('keeps the K-line in the home column but not on a Market page', () => {
    const { getByTestId, unmount } = render(
      <SwapHeaderContainer singleSwapBridgeTab singleSwapBridgeTitle="Swap" />,
    );
    // The home column has no chart beside it.
    expect(
      getByTestId('swap-header-right-actions').getAttribute('data-hide-kline'),
    ).toBe('false');
    unmount();

    const market = render(
      <SwapHeaderContainer
        singleSwapBridgeTab
        enterFrom={ESwapSource.MARKET}
      />,
    );
    // The Market page shows its own chart next to the form.
    expect(
      market
        .getByTestId('swap-header-right-actions')
        .getAttribute('data-hide-kline'),
    ).toBe('true');
  });
});
