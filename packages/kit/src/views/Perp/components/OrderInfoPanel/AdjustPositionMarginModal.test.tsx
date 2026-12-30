/** @jest-environment jsdom */
import { type ReactNode, createContext, useContext } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { showAdjustPositionMarginDialog } from './AdjustPositionMarginModal';

import type { IntlShape } from 'react-intl';

const accountAddress = '0x123';
const mockExternalId = 'external--60--test-connection';
const mockSelectedAddress = createContext(accountAddress);
const mockActiveAddress = createContext<string | undefined>(accountAddress);
const mockUpdateMargin = jest.fn();
let mockPositionsOwner = accountAddress;
let mockPositionVisible = false;
const mockUseContext = useContext;
const mockGetSymbolMeta = jest.fn<
  Promise<{ assetId: number } | undefined>,
  [{ coin: string }]
>();
const mockDialogShow = jest.fn<
  {
    close: jest.Mock;
    getForm: jest.Mock;
    isExist: jest.Mock;
  },
  [{ renderContent: ReactNode; sheetDragArea?: string }]
>(() => ({
  close: jest.fn(),
  getForm: jest.fn(),
  isExist: jest.fn(() => true),
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Button: ({
      children,
      testID,
      disabled,
      onPress,
    }: {
      children: ReactNode;
      testID: string;
      disabled: boolean;
      onPress: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Dialog: {
      show: (params: { renderContent: ReactNode; sheetDragArea?: string }) =>
        mockDialogShow(params),
    },
    Icon: () => null,
    Select: () => null,
    SizableText: Container,
    useMedia: () => ({ md: false }),
    XStack: Container,
    YStack: Container,
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getSymbolMeta: (params: { coin: string }) => mockGetSymbolMeta(params),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  usePerpsActivePositionAtom: () => [
    {
      accountAddress: mockPositionsOwner,
      activePositions: mockPositionVisible
        ? [
            {
              position: {
                coin: 'BTC',
                szi: '1',
                entryPx: '100',
                positionValue: '100',
                marginUsed: '10',
                leverage: { type: 'isolated', value: 10 },
              },
            },
          ]
        : [],
    },
  ],
  useHyperliquidActions: () => ({
    current: {
      updateIsolatedMargin: mockUpdateMargin,
    },
  }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [
    {
      accountId: mockExternalId,
      accountAddress: mockUseContext(mockActiveAddress),
    },
  ],
  usePerpsAccountDisplaySnapshotAtom: () => [{ entries: {} }],
  getPerpsAccountDisplaySnapshotEntry: () => ({
    account: { accountId: mockExternalId, accountAddress },
  }),
  usePerpsComputedAccountValueAtom: () => [{ withdrawable: '100' }],
}));

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms',
  () => ({
    useActiveAccount: () => ({
      activeAccount: {
        ready: true,
        account: {
          id: mockExternalId,
          address: mockUseContext(mockSelectedAddress),
        },
      },
    }),
  }),
);

jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({
    children,
  }: {
    children?: ReactNode;
  }) => <>{children}</>,
}));

jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock('../PerpKeyboardAwareDialogContent', () => ({
  PerpKeyboardAwareDialogContent: ({
    children,
  }: {
    children: (actionPinned: boolean) => ReactNode;
  }) => <div data-testid="perp-keyboard-aware-content">{children(false)}</div>,
}));

jest.mock('../TradingGuardWrapper', () => ({
  TradingGuardWrapper: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock('../TradingPanel/inputs/TradingFormInput', () => ({
  TradingFormInput: ({
    value,
    onChange,
    keypadShortcuts,
  }: {
    value: string;
    onChange: (next: string) => void;
    keypadShortcuts?: unknown[];
  }) => (
    <input
      value={value}
      data-shortcut-count={keypadShortcuts?.length ?? 0}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isNativeIOS: false,
    isNativeAndroid: false,
  },
}));

const env = platformEnv as {
  isNative: boolean;
  isNativeIOS: boolean;
  isNativeAndroid: boolean;
};

const intl = {
  formatMessage: ({ id }: { id: string }) => id,
} as unknown as IntlShape;

describe('AdjustPositionMarginModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    env.isNative = false;
    env.isNativeIOS = false;
    env.isNativeAndroid = false;
    mockGetSymbolMeta.mockResolvedValue({ assetId: 1 });
  });

  it('withdraws margin controls when an external address changes under the same connection id', async () => {
    const next = '0x456';
    const open = (owner: string) => {
      showAdjustPositionMarginDialog({
        coin: 'BTC',
        expectedAccountAddress: owner,
        dialog: Dialog,
        intl,
      });
      return mockDialogShow.mock.calls.at(-1)?.[0].renderContent;
    };
    const scope = (
      selected: string,
      active: string | undefined,
      form: ReactNode,
    ) => (
      <mockSelectedAddress.Provider value={selected}>
        <mockActiveAddress.Provider value={active}>
          {form}
        </mockActiveAddress.Provider>
      </mockSelectedAddress.Provider>
    );
    mockPositionVisible = true;
    try {
      const form = open(accountAddress);
      const view = render(scope(accountAddress, accountAddress, form));
      const amount = await view.findByRole('textbox');
      fireEvent.change(amount, { target: { value: '2' } });
      view.rerender(scope(next, accountAddress, form));
      expect(view.queryByRole('textbox')).toBeNull();
      view.rerender(scope(next, undefined, form));
      expect(view.queryByRole('textbox')).toBeNull();
      expect(mockUpdateMargin).not.toHaveBeenCalled();
      mockPositionsOwner = next;
      view.rerender(scope(next, next, open(next)));
      fireEvent.change(await view.findByRole('textbox'), {
        target: { value: '3' },
      });
      await act(async () => fireEvent.click(view.getByTestId('perp-btn')));
      expect(mockUpdateMargin).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedAccountAddress: next,
          ntli: 3_000_000,
        }),
      );
    } finally {
      mockPositionsOwner = accountAddress;
      mockPositionVisible = false;
    }
  });

  it('uses page dialog only on iOS and keeps desktop, web, and Android global', async () => {
    const pageDialogShow = jest.fn<
      {
        close: jest.Mock;
        getForm: jest.Mock;
        isExist: jest.Mock;
      },
      [{ renderContent: ReactNode; sheetDragArea?: string }]
    >(() => ({
      close: jest.fn(),
      getForm: jest.fn(),
      isExist: jest.fn(() => true),
    }));
    const pageDialog = { show: pageDialogShow } as never;

    // Desktop / Web -> global Dialog
    showAdjustPositionMarginDialog({
      coin: 'BTC',
      expectedAccountAddress: accountAddress,
      dialog: pageDialog,
      intl,
    });
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockDialogShow.mock.calls[0]?.[0]?.sheetDragArea).toBeUndefined();
    expect(pageDialogShow).not.toHaveBeenCalled();

    // Android -> global Dialog with header-only drag so scroll gestures stay inside body
    env.isNative = true;
    env.isNativeAndroid = true;
    showAdjustPositionMarginDialog({
      coin: 'BTC',
      expectedAccountAddress: accountAddress,
      dialog: pageDialog,
      intl,
    });
    expect(mockDialogShow).toHaveBeenCalledTimes(2);
    expect(mockDialogShow.mock.calls[1]?.[0]?.sheetDragArea).toBe('header');
    expect(pageDialogShow).not.toHaveBeenCalled();

    // iOS -> in-page dialog wrapped in keyboard-aware content
    env.isNativeAndroid = false;
    env.isNativeIOS = true;
    showAdjustPositionMarginDialog({
      tradingUiMode: 'simple',
      coin: 'BTC',
      expectedAccountAddress: accountAddress,
      dialog: pageDialog,
      intl,
    });
    expect(pageDialogShow).toHaveBeenCalledTimes(1);
    expect(pageDialogShow.mock.calls[0]?.[0]?.sheetDragArea).toBeUndefined();
    expect(mockDialogShow).toHaveBeenCalledTimes(2);

    mockPositionVisible = true;
    try {
      const { findByTestId, getByRole } = render(
        <>{pageDialogShow.mock.calls[0]?.[0]?.renderContent}</>,
      );
      expect(await findByTestId('perp-keyboard-aware-content')).toBeTruthy();
      const amount = getByRole('textbox');
      expect(amount.dataset.shortcutCount).toBe('0');
      fireEvent.change(amount, { target: { value: '2' } });
      expect(amount.dataset.shortcutCount).toBe('0');
      expect(getByRole('button').hasAttribute('disabled')).toBe(false);
      expect(mockUpdateMargin).not.toHaveBeenCalled();
    } finally {
      mockPositionVisible = false;
    }
  });
});
