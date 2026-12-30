/** @jest-environment jsdom */

import { Dialog } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { showAddPositionDialog } from '../../OrderInfoPanel/AddPositionDialog';
import { showLimitOrderDialog } from '../panels/LimitOrderForm';

import { showOrderConfirmDialog } from './OrderConfirmModal';
import { showPerpsUnifoldDepositMenuDialog } from './UnifoldDeposit/showUnifoldDepositModals';

import type { IntlShape } from 'react-intl';

const mockDialog = { close: jest.fn(), isExist: jest.fn(() => true) };

jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: jest.fn(() => mockDialog), Header: () => null },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton',
  () => ({ AccountSelectorCreateAddressButton: () => null }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/spot', () => ({}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayPageHostScope: 'OverlayPageHostScope',
  OverlayPageOwnerScope: 'OverlayPageOwnerScope',
}));
jest.mock('../../../hooks', () => ({}));
jest.mock('../../../hooks/useActiveTradeDisplay', () => ({}));
jest.mock('../../../hooks/useCoinOrderBookTop', () => ({}));
jest.mock('../../../hooks/useTradingPrice', () => ({}));
jest.mock('../../../hooks/useAggressiveLimitPriceWarning', () => ({}));
jest.mock('../../../hooks/useEnableTradingWithDepositFallback', () => ({}));
jest.mock('../../../hooks/useOrderPrice', () => ({}));
jest.mock('../../../hooks/usePerpsAccountScopedActivePositions', () => ({}));
jest.mock('../../../hooks/usePerpsCrossAvailableAfterMaintenance', () => ({}));
jest.mock('../../../hooks/usePerpsMarketDataFreshness', () => ({}));
jest.mock('../../../hooks/useShowDepositWithdrawModal', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector',
  () => ({}),
);
jest.mock('../../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: 'AccountMirror',
}));
jest.mock('../../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: 'PerpsMirror',
}));
jest.mock('../../TradingGuardWrapper', () => ({}));
jest.mock('../components/LiquidationPriceDisplay', () => ({}));
jest.mock('../selectors/bboDisplay', () => ({}));
jest.mock('./AggressiveLimitPriceWarning', () => ({}));
jest.mock('./EnableTradingStepsDialog', () => ({}));
jest.mock('./UnifoldDeposit/DepositMethodIllustration', () => ({}));
jest.mock('./UnifoldDeposit/UnifoldTrackerContent', () => ({}));
jest.mock('./UnifoldDeposit/UnifoldTransferContent', () => ({}));
jest.mock('../panels/PerpTradingForm', () => ({}));
jest.mock('../components/PerpsAccountNumberValue', () => ({}));
jest.mock('../components/PerpsFirstDepositPromptCard', () => ({}));
jest.mock('../inputs/PriceInput', () => ({}));
jest.mock('../inputs/SizeInput', () => ({}));
jest.mock('../inputs/TpSlFormInput', () => ({}));
jest.mock('../selectors/BBOSelector', () => ({}));
jest.mock('../selectors/TimeInForceSelector', () => ({}));
jest.mock('../../PerpsSlider', () => ({}));

const intl = { formatMessage: ({ id }: { id: string }) => id } as IntlShape;
const sourcePage = { hostKey: 'main-host', ownerKey: 'perps-page' };
const orderOptions = { intl, expectedAccountAddress: '0xabc' };

describe('Perps deposit menu presentation', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  it.each([
    { ios26: true, pad: false, inPage: true, scoped: true },
    { ios26: true, pad: false, inPage: false, scoped: false },
    { ios26: true, pad: true, inPage: true, scoped: false },
    { ios26: false, pad: false, inPage: true, scoped: false },
  ])(
    'uses the bottom-aligned page sheet only on iOS 26 phones with a page host ($ios26, $pad, $inPage)',
    ({ ios26, pad, inPage, scoped }) => {
      jest.replaceProperty(platformEnv, 'isNativeIOS26Plus', ios26);
      jest.replaceProperty(platformEnv, 'isNativeIOSPhone', !pad);
      const pageShow = jest.fn(() => ({
        ...mockDialog,
        getForm: () => undefined,
      }));
      showPerpsUnifoldDepositMenuDialog({
        intl,
        walletName: 'OneKey',
        showTrackerAction: false,
        onAction: jest.fn(),
        dialogInTab: inPage ? { show: pageShow } : undefined,
      });
      expect(pageShow).toHaveBeenCalledTimes(scoped ? 1 : 0);
      expect(Dialog.show).toHaveBeenCalledTimes(scoped ? 0 : 1);
    },
  );
});

describe('Perps global tickets restore their source page inside content', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens Add Position above the iOS tab bar without a page host', () => {
    const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      showAddPositionDialog({
        coin: 'BTC',
        isBuy: true,
        accountAddress: orderOptions.expectedAccountAddress,
        intl,
      });
      expect(Dialog.show).toHaveBeenCalledTimes(1);
      const options = jest.mocked(Dialog.show).mock.calls[0][0];
      expect(options).toMatchObject({
        disableDrag: true,
        iosSheetWithInlineKeyboard: true,
      });
      expect(options).not.toHaveProperty('overlayPage');
      expect(options).not.toHaveProperty('portalContainer');
    } finally {
      native.restore();
      ios.restore();
    }
  });

  it.each([
    ['order', () => showOrderConfirmDialog({ sourcePage, ...orderOptions })],
    [
      'limit',
      () =>
        showLimitOrderDialog({
          sourcePage,
          symbol: 'BTC',
          price: '83000',
          intl,
        }),
    ],
  ])(
    '%s keeps its parent global and restores the original content scope',
    (_name, show) => {
      show();
      const options = jest.mocked(Dialog.show).mock.calls[0][0];
      expect(options).not.toHaveProperty('portalContainer');
      expect(options).not.toHaveProperty('overlayPage');
      const host = options.renderContent as React.ReactElement<{
        hostKey: string;
        children: React.ReactElement<{ ownerKey: string }>;
      }>;
      expect(host.type).toBe('OverlayPageHostScope');
      expect(host.props.hostKey).toBe(sourcePage.hostKey);
      expect(host.props.children.type).toBe('OverlayPageOwnerScope');
      expect(host.props.children.props.ownerKey).toBe(sourcePage.ownerKey);
    },
  );

  it('rejects missing page ownership without opening a global ticket', () => {
    expect(() => showOrderConfirmDialog(orderOptions)).toThrow(
      'Order confirmation requires a source page',
    );
    expect(() =>
      showLimitOrderDialog({
        symbol: 'BTC',
        price: '83000',
        intl,
      }),
    ).toThrow('Limit order requires a source page');
    expect(Dialog.show).not.toHaveBeenCalled();
  });
});
