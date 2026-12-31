/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { render } from '@testing-library/react';

import { EPageType } from '@onekeyhq/components';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESwapAlertLevel,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import SwapAlertContainer from './SwapAlertContainer';
import SwapOldSwapBridgeLimitContainer from './SwapOldSwapBridgeLimitContainer';
import SwapSwapMbContainer from './SwapSwapMbContainer';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children);
  return {
    EPageType: { modal: 'modal' },
    KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET: 0,
    Keyboard: { AwareScrollView: Container },
    ScrollView: Container,
    SizableText: Container,
    XStack: Container,
    YStack: Container,
    useBackHandler: () => undefined,
    useMedia: () => ({ gtLg: false }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => ['swap'],
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../hooks/useSwapLimitOrdersVisibilityRefresh', () => ({
  useSwapLimitOrdersVisibilityRefresh: () => undefined,
}));
jest.mock('./SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryScrollToTop: jest.fn(),
}));
jest.mock('../../components/SwapOrderTypeSelect', () => ({
  __esModule: true,
  default: () => {
    const { createElement } =
      jest.requireActual<typeof import('react')>('react');
    return createElement('div', { 'data-testid': 'order-type-select' });
  },
}));
jest.mock('../../components/LimitDesktopOrderPanel', () => () => null);
jest.mock('../../components/SwapProviderListPanel', () => () => null);
jest.mock('../../components/SwapRecentTokenPairsGroup', () => () => null);
jest.mock('../../components/SwapThirdPartyNotice', () => ({
  SwapThirdPartyNotice: () => null,
}));
jest.mock('./LimitInfoContainer', () => () => null);
jest.mock('./LimitOrderOpenItem', () => () => null);
jest.mock('./SwapActionsState', () => () => null);
jest.mock('./SwapAlertContainer', () => jest.fn(() => null));
jest.mock('./SwapHeaderRightActionContainer', () => () => null);
jest.mock('./SwapPendingHistoryList', () => () => null);
jest.mock('./SwapProTabListContainer', () => () => null);
jest.mock('./SwapQuoteInput', () => () => null);
jest.mock('./SwapQuoteResult', () => () => null);
jest.mock('./SwapQuoteStockMarketStatusAlert', () => ({
  SwapQuoteStockMarketStatusAlert: () => null,
}));
jest.mock('./SwapTipsContainer', () => () => null);

const noop = () => {};
const formProps = {
  pageType: EPageType.modal,
  onSelectToken: noop,
  fetchLoading: false,
  onSelectPercentageStage: noop,
  onBalanceMaxPress: noop,
  onPreSwap: noop,
  privacyRegion: {} as ComponentProps<
    typeof SwapSwapMbContainer
  >['privacyRegion'],
  onToAnotherAddressModal: noop,
  onOpenProviderList: noop,
  refreshAction: noop,
  quoteLoading: false,
  quoteEventFetching: false,
  hasXmrQuoteAddresses: false,
  alerts: { states: [], quoteId: '' },
  onSelectRecentTokenPairs: noop,
  onOpenOrdersClick: noop,
  fromTokenAmountValue: '',
  swapRecentTokenPairs: [],
};

describe('the Market / Limit selector above the swap form', () => {
  const forms: Array<{
    name: string;
    renderForm: (hideOrderTypeSelect?: boolean) => ReturnType<typeof render>;
  }> = [
    {
      name: 'desktop and web form',
      renderForm: (hideOrderTypeSelect) =>
        render(
          <SwapOldSwapBridgeLimitContainer
            {...formProps}
            storeName={EJotaiContextStoreNames.swapModal}
            swapTypeSwitch={ESwapTabSwitchType.SWAP}
            isWrapped={false}
            hideOrderTypeSelect={hideOrderTypeSelect}
          />,
        ),
    },
    {
      name: 'phone form',
      renderForm: (hideOrderTypeSelect) =>
        render(
          <SwapSwapMbContainer
            {...formProps}
            onTokenPress={noop}
            supportNetworksList={[]}
            supportNetworksReady
            hideOrderTypeSelect={hideOrderTypeSelect}
          />,
        ),
    },
  ];

  it.each(forms)('shows on the $name', ({ renderForm }) => {
    expect(renderForm().getByTestId('order-type-select')).toBeTruthy();
  });

  it.each(forms)(
    'stays out of the $name of a swap opened for one job',
    ({ renderForm }) => {
      expect(renderForm(true).queryByTestId('order-type-select')).toBeNull();
    },
  );
});

it('shows the Home network warning in the standard alert slot independently of quote loading', () => {
  const props = {
    ...formProps,
    storeName: EJotaiContextStoreNames.swapHomeTradePanel,
    swapTypeSwitch: ESwapTabSwitchType.SWAP,
    isWrapped: false,
    quoteLoading: true,
    alerts: { states: [{ message: 'Previous quote' }], quoteId: 'previous' },
  };
  const alert = jest.mocked(SwapAlertContainer);
  alert.mockClear();
  const view = render(
    <SwapOldSwapBridgeLimitContainer
      {...props}
      unsupportedHomeNetworkName="Algorand"
    />,
  );
  expect(alert.mock.calls.at(-1)?.[0].alerts).toEqual([
    {
      alertLevel: ESwapAlertLevel.WARNING,
      message: ETranslations.swap_network_not_supported__msg,
    },
  ]);
  alert.mockClear();
  view.rerender(<SwapOldSwapBridgeLimitContainer {...props} />);
  expect(alert).not.toHaveBeenCalled();
});
