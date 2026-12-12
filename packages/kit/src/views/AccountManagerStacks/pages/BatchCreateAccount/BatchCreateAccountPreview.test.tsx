/** @jest-environment jsdom */
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';

import { InvalidPIN } from '@onekeyhq/shared/src/errors';
import {
  ThirdPartyAppNotInstalled,
  ThirdPartyPassphraseAlwaysOnDevice,
} from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import type { ETranslations } from '@onekeyhq/shared/src/locale';

import BatchCreateAccountPreview from './BatchCreateAccountPreview';

const mockPreviewBatchBuildAccounts = jest.fn<
  Promise<{ accountsForCreate: unknown[] }>,
  [unknown]
>();
const mockBuildIndexesByFromAndTo = jest.fn<Promise<number[]>, [unknown]>(
  async () => [0, 1, 2],
);
const mockGetNetwork = jest.fn(async () => ({
  id: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  decimals: 18,
  impl: 'evm',
  chainId: '1',
}));
const mockGetNetworkIdsCompatibleWithWalletId = jest.fn(async () => ({
  networkIdsCompatible: ['evm--1'],
}));
const mockFetchAccountNativeBalance = jest.fn(async () => ({
  balance: '0',
}));

jest.mock('react-intl', () => {
  const actual = jest.requireActual<typeof import('react-intl')>('react-intl');
  const intl = actual.createIntl({
    locale: 'zh-CN',
    messages: jest.requireActual('@onekeyhq/shared/src/locale/json/zh_CN.json'),
  });
  return { ...actual, useIntl: () => intl };
});

jest.mock('@onekeyhq/components', () => {
  const Page = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  Page.Header = ({
    headerRight,
  }: {
    headerRight?: () => ReactNode;
    title?: string;
  }) => <div>{headerRight?.()}</div>;
  Page.Body = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  Page.Footer = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  Page.FooterActions = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );

  const ButtonGroup = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  ButtonGroup.Item = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );

  const Select = () => null;
  Select.Item = () => null;

  return {
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    ButtonGroup,
    Checkbox: () => null,
    Divider: () => null,
    Icon: () => null,
    IconButton: () => null,
    NumberSizeableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Page,
    Popover: () => null,
    Select,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    Stack: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    Table: ({
      dataSource,
      showSkeleton,
    }: {
      dataSource?: unknown[];
      showSkeleton?: boolean;
    }) => (
      <div
        data-testid="batch-create-account-table"
        data-loading={String(Boolean(showSkeleton))}
        data-count={String(dataSource?.length ?? 0)}
      />
    ),
    Toast: {
      error: jest.fn(),
      success: jest.fn(),
      message: jest.fn(),
    },
    XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useMedia: () => ({ gtMd: false }),
    useNetInfo: () => ({ isRawInternetReachable: true }),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: () => {
      let resolve: (val?: unknown) => void = () => undefined;
      let reject: (err?: unknown) => void = () => undefined;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    },
  };
});

jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
  ControlledNetworkSelectorTrigger: () => null,
}));

jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/DeriveTypeSelectorTrigger',
  () => ({
    DeriveTypeSelectorFormInput: ({
      value,
      onChange,
    }: {
      value?: string;
      onChange?: (next: string) => void;
    }) => {
      useEffect(() => {
        if (!value) {
          onChange?.('default');
        }
      }, [value, onChange]);
      return null;
    },
  }),
);

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pop: jest.fn(),
    popStack: jest.fn(),
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: <T,>(
    method: () => Promise<T>,
    deps: unknown[] = [],
    options?: { initResult?: T },
  ) => {
    const [result, setResult] = useState<T | undefined>(options?.initResult);
    const [isLoading, setIsLoading] = useState(false);
    const methodRef = useRef(method);
    methodRef.current = method;

    const run = useCallback(async () => {
      setIsLoading(true);
      try {
        const next = await methodRef.current();
        setResult(next);
      } catch {
        // Component catch block stores previewError and rethrows for global handlers.
      } finally {
        setIsLoading(false);
      }
    }, []);

    useEffect(() => {
      void run();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);

    return { result, isLoading, setResult, run };
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorEditModeAtom: () => [false, jest.fn()],
}));

jest.mock('./PreviewAdvancedDialog', () => ({
  showBatchCreateAccountPreviewAdvancedDialog: jest.fn(),
}));
jest.mock('./PreviewPageNumberDialog', () => ({
  showBatchCreateAccountPreviewPageNumberDialog: jest.fn(),
}));
jest.mock('./ProcessingDialog', () => ({
  showBatchCreateAccountProcessingDialog: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: {
      accountCreatePerf: {
        createAddressRunStart: jest.fn(),
        createAddressRunFinished: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceBatchCreateAccount: {
      buildIndexesByFromAndTo: (params: unknown) =>
        mockBuildIndexesByFromAndTo(params),
      previewBatchBuildAccounts: (params: unknown) =>
        mockPreviewBatchBuildAccounts(params),
    },
    serviceNetwork: {
      getNetwork: () => mockGetNetwork(),
      getNetworkIdsCompatibleWithWalletId: () =>
        mockGetNetworkIdsCompatibleWithWalletId(),
    },
    serviceAccountProfile: {
      fetchAccountNativeBalance: () => mockFetchAccountNativeBalance(),
    },
  },
}));

const zhCNMessages: Record<string, string> = jest.requireActual(
  '@onekeyhq/shared/src/locale/json/zh_CN.json',
);

function renderPreview() {
  return render(
    <BatchCreateAccountPreview
      navigation={{} as never}
      route={
        {
          key: 'batch-preview',
          name: 'BatchCreateAccountPreview',
          params: {
            walletId: 'hw-1',
            networkId: 'evm--1',
            from: '1',
            count: '10',
          },
        } as never
      }
    />,
  );
}

describe('BatchCreateAccountPreview error i18n', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it.each([InvalidPIN, ThirdPartyPassphraseAlwaysOnDevice])(
    'renders localized message for hardware error %p instead of raw English message',
    async (ErrorClass) => {
      const error = new ErrorClass({
        payload: { error: 'Raw English SDK failure' },
      });
      // Simulate cross-runtime plain error object crossing from background to UI.
      const serializedError = toPlainErrorObject(error);
      mockPreviewBatchBuildAccounts.mockRejectedValueOnce(serializedError);

      const { getByText, queryByText } = renderPreview();

      const expectedLocalized = zhCNMessages[error.key as string];
      await waitFor(() => {
        expect(getByText(expectedLocalized)).toBeTruthy();
      });
      expect(queryByText('Raw English SDK failure')).toBeNull();
    },
  );

  it('interpolates info params into the localized hardware error message', async () => {
    const error = new ThirdPartyAppNotInstalled({
      payload: { error: 'Open Ethereum app on your device' },
      info: { appName: 'Ethereum' },
      appName: 'Ethereum',
    });
    mockPreviewBatchBuildAccounts.mockRejectedValueOnce(
      toPlainErrorObject(error),
    );

    const { getByText, queryByText } = renderPreview();

    const expectedLocalized = zhCNMessages[error.key as string].replace(
      '{appName}',
      'Ethereum',
    );
    await waitFor(() => {
      expect(getByText(expectedLocalized)).toBeTruthy();
    });
    expect(queryByText('Open Ethereum app on your device')).toBeNull();
  });

  it('falls back to raw message when error has no known translation key', async () => {
    mockPreviewBatchBuildAccounts.mockRejectedValueOnce({
      key: 'onekey_error' as ETranslations,
      message: 'Raw fallback error message',
    });

    const { getByText } = renderPreview();

    await waitFor(() => {
      expect(getByText('Raw fallback error message')).toBeTruthy();
    });
  });

  it('falls back to Error.message when error has no key property', async () => {
    mockPreviewBatchBuildAccounts.mockRejectedValueOnce(
      new Error('Plain network timeout'),
    );

    const { getByText } = renderPreview();

    await waitFor(() => {
      expect(getByText('Plain network timeout')).toBeTruthy();
    });
  });

  it('falls back to generic Error when error has neither key nor message', async () => {
    mockPreviewBatchBuildAccounts.mockRejectedValueOnce({});

    const { getByText } = renderPreview();

    await waitFor(() => {
      expect(getByText('Error')).toBeTruthy();
    });
  });

  it('clears the error view and shows accounts after clicking retry', async () => {
    const error = new InvalidPIN({
      payload: { error: 'PIN invalid' },
    });
    mockPreviewBatchBuildAccounts
      .mockRejectedValueOnce(toPlainErrorObject(error))
      .mockResolvedValueOnce({
        accountsForCreate: [
          {
            id: 'acc-1',
            pathIndex: 0,
            address: '0x1111111111111111111111111111111111111111',
            displayAddress: '0x1111...1111',
            existsInDb: false,
          },
        ],
      });

    const { getByTestId, getByText, queryByText } = renderPreview();

    const expectedLocalized = zhCNMessages[error.key as string];
    await waitFor(() => {
      expect(getByText(expectedLocalized)).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(getByTestId('account-manager-btn'));
    });

    await waitFor(() => {
      expect(queryByText(expectedLocalized)).toBeNull();
      expect(getByTestId('batch-create-account-table')).toBeTruthy();
    });
    expect(mockPreviewBatchBuildAccounts).toHaveBeenCalledTimes(2);
  });
});
