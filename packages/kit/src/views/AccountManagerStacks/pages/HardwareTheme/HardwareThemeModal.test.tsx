/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ImageCrop, Toast } from '@onekeyhq/components';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountManagerStacksRoutes } from '@onekeyhq/shared/src/routes';
import deviceHomeScreenUtils from '@onekeyhq/shared/src/utils/deviceHomeScreenUtils';

import HardwareThemeModal from './HardwareThemeModal';

const mockClose = jest.fn<void, []>();
const mockGetDeviceThemeConfig = jest.fn<Promise<unknown>, [unknown]>();
const mockSetDeviceTheme = jest.fn<Promise<unknown>, [unknown]>();
const mockResetDeviceTheme = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (method: () => Promise<unknown>) => {
      const [result, setResult] = React.useState<unknown>();
      const [isLoading, setIsLoading] = React.useState<boolean>(true);
      const methodRef = React.useRef(method);
      methodRef.current = method;

      const run = React.useCallback(async () => {
        setIsLoading(true);
        try {
          const next = await methodRef.current();
          setResult(next);
          return next;
        } finally {
          setIsLoading(false);
        }
      }, []);

      React.useEffect(() => {
        void run();
      }, [run]);

      return { result, isLoading, run };
    },
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      getDeviceThemeConfig: (params: unknown) =>
        mockGetDeviceThemeConfig(params),
      setDeviceTheme: (params: unknown) => mockSetDeviceTheme(params),
      resetDeviceTheme: (params: unknown) => mockResetDeviceTheme(params),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    toastIfError: jest.fn(),
    showToastOfError: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/deviceHomeScreenUtils', () => ({
  __esModule: true,
  default: {
    buildCustomThemeIconBase64: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/imageUtils', () => ({
  __esModule: true,
  default: {
    prefixBase64Uri: (value: string, mime = 'image/jpeg') =>
      `data:${mime};base64,${value}`,
  },
}));

jest.mock('@onekeyhq/components', () => {
  const Page = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  Page.Header = ({ title }: { title?: string }) => <h1>{title}</h1>;
  Page.Body = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  Page.Footer = ({
    confirmButtonProps,
    onConfirm,
  }: {
    confirmButtonProps?: {
      disabled?: boolean;
      loading?: boolean;
      testID?: string;
    };
    onConfirm?: (close: () => void) => Promise<void>;
  }) => (
    <button
      type="button"
      data-testid={confirmButtonProps?.testID}
      disabled={Boolean(
        confirmButtonProps?.disabled || confirmButtonProps?.loading,
      )}
      onClick={() => {
        if (onConfirm) {
          void onConfirm(mockClose).catch(() => undefined);
        }
      }}
    >
      Confirm
    </button>
  );

  return {
    Button: ({
      children,
      disabled,
      loading,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      disabled?: boolean;
      loading?: boolean;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={Boolean(disabled || loading)}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Icon: () => null,
    IconButton: ({
      disabled,
      onPress,
      testID,
    }: {
      disabled?: boolean;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={Boolean(disabled)}
        onClick={onPress}
      >
        IconButton
      </button>
    ),
    Image: ({
      source,
      testID,
    }: {
      source?: { uri?: string };
      testID?: string;
    }) => <img alt="" data-testid={testID} src={source?.uri} />,
    ImageCrop: {
      openPicker: jest.fn(),
    },
    Input: ({
      value,
      onChangeText,
      placeholder,
      disabled,
      testID,
    }: {
      value?: string;
      onChangeText?: (text: string) => void;
      placeholder?: string;
      disabled?: boolean;
      testID?: string;
    }) => (
      <input
        data-testid={testID}
        value={value ?? ''}
        placeholder={placeholder}
        disabled={Boolean(disabled)}
        onChange={(event) => onChangeText?.(event.target.value)}
      />
    ),
    Page,
    SizableText: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <span data-testid={testID}>{children}</span>,
    Spinner: () => <span data-testid="hardware-theme-spinner" />,
    Stack: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) =>
      onPress ? (
        <button type="button" data-testid={testID} onClick={onPress}>
          {children}
        </button>
      ) : (
        <div data-testid={testID}>{children}</div>
      ),
    Switch: ({
      value,
      disabled,
      onChange,
      testID,
    }: {
      value?: boolean;
      disabled?: boolean;
      onChange?: (checked: boolean) => void;
      testID?: string;
    }) => (
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(value)}
        disabled={Boolean(disabled)}
        data-testid={testID}
        onClick={() => onChange?.(!value)}
      >
        Switch
      </button>
    ),
    Toast: {
      success: jest.fn(),
      error: jest.fn(),
    },
    XStack: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    YStack: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
  };
});

function renderThemeModal() {
  const device = {
    id: 'device-pro2-1',
    name: 'Pro 2',
    deviceType: EDeviceType.Pro2,
    features: '{}',
    connectId: 'pro2-connect-1',
    uuid: 'uuid-pro2-1',
    deviceId: 'hw-pro2-1',
    settingsRaw: '{}',
    createdAt: 0,
    updatedAt: 0,
  };
  return render(
    <HardwareThemeModal
      navigation={{} as ComponentProps<typeof HardwareThemeModal>['navigation']}
      route={{
        key: 'theme-test',
        name: EAccountManagerStacksRoutes.HardwareThemeModal,
        params: { device: device as never },
      }}
    />,
  );
}

describe('HardwareThemeModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetDeviceThemeConfig.mockResolvedValue({
      iconSize: { width: 255, height: 255, radius: 40 },
      activeThemePath: null,
    });
    mockSetDeviceTheme.mockResolvedValue({
      path: 'vol1:/theme/theme.okpkg',
      themePath: 'vol1:/theme/theme.json',
      size: 512,
      entries: ['theme.json'],
    });
    mockResetDeviceTheme.mockResolvedValue({
      themePath: null,
    });
  });

  it('displays active theme path when configured and resets to default', async () => {
    mockGetDeviceThemeConfig
      .mockResolvedValueOnce({
        iconSize: { width: 255, height: 255, radius: 40 },
        activeThemePath: 'vol1:/theme/theme.json',
      })
      .mockResolvedValueOnce({
        iconSize: { width: 255, height: 255, radius: 40 },
        activeThemePath: null,
      });

    renderThemeModal();

    expect(
      (await screen.findByTestId('hardware-theme-active-path')).textContent,
    ).toBe('vol1:/theme/theme.json');
    expect(
      screen
        .getByTestId('hardware-theme-apply-button')
        .hasAttribute('disabled'),
    ).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByTestId('hardware-theme-reset-button'));
    });

    await waitFor(() => {
      expect(mockResetDeviceTheme).toHaveBeenCalledWith({
        dbDeviceId: 'device-pro2-1',
      });
    });
    expect(Toast.success).toHaveBeenCalledWith({
      title: ETranslations.global_success,
    });
    expect(screen.getByTestId('hardware-theme-active-path').textContent).toBe(
      ETranslations.global_default,
    );
  });

  it('applies the Emerald preset through serviceHardware.setDeviceTheme', async () => {
    renderThemeModal();
    await screen.findByTestId('hardware-theme-active-path');

    fireEvent.click(screen.getByTestId('hardware-theme-preset-emerald'));
    expect(
      screen
        .getByTestId('hardware-theme-apply-button')
        .hasAttribute('disabled'),
    ).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByTestId('hardware-theme-apply-button'));
    });

    await waitFor(() => {
      expect(mockSetDeviceTheme).toHaveBeenCalledWith({
        dbDeviceId: 'device-pro2-1',
        themeParams: {
          id: 'emerald',
          portfolioColors: [
            '#10b981',
            '#06b6d4',
            '#3b82f6',
            '#8b5cf6',
            '#f59e0b',
          ],
          portfolioOtherColor: '#64748b',
          portfolioGradient: true,
        },
      });
    });
    expect(Toast.success).toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalled();
  });

  it('validates incomplete portfolio colors before calling setDeviceTheme', async () => {
    renderThemeModal();
    await screen.findByTestId('hardware-theme-active-path');

    fireEvent.change(screen.getByTestId('hardware-theme-portfolio-color-0'), {
      target: { value: '#10B981' },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('hardware-theme-apply-button'));
    });

    expect(mockSetDeviceTheme).not.toHaveBeenCalled();
    expect(errorToastUtils.toastIfError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Enter all 5 portfolio colors using #RRGGBB format.',
      }),
    );
    expect(errorToastUtils.showToastOfError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Enter all 5 portfolio colors using #RRGGBB format.',
      }),
    );
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('picks, crops to 255x255, applies, and clears hero icons', async () => {
    jest.mocked(ImageCrop.openPicker).mockResolvedValueOnce({
      data: 'data:image/png;base64,AAAA',
    } as never);
    jest
      .mocked(deviceHomeScreenUtils.buildCustomThemeIconBase64)
      .mockResolvedValueOnce('Q1VTVE9NX0lDT04=');

    renderThemeModal();
    await screen.findByTestId('hardware-theme-active-path');

    await act(async () => {
      fireEvent.click(screen.getByTestId('hardware-theme-hero-icon-settings'));
    });

    expect(ImageCrop.openPicker).toHaveBeenCalledWith({
      width: 255,
      height: 255,
    });
    expect(
      deviceHomeScreenUtils.buildCustomThemeIconBase64,
    ).toHaveBeenCalledWith({
      url: 'data:image/png;base64,AAAA',
      sizeInfo: { width: 255, height: 255, radius: 40 },
    });

    const clearBtn = await screen.findByTestId(
      'hardware-theme-hero-icon-clear-settings',
    );
    expect(clearBtn).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId('hardware-theme-apply-button'));
    });

    expect(mockSetDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: 'device-pro2-1',
      themeParams: {
        heroIcons: {
          settings: 'Q1VTVE9NX0lDT04=',
        },
      },
    });

    fireEvent.click(
      screen.getByTestId('hardware-theme-hero-icon-clear-settings'),
    );
    expect(
      screen.queryByTestId('hardware-theme-hero-icon-clear-settings'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('hardware-theme-apply-button')
        .hasAttribute('disabled'),
    ).toBe(true);
  });
});
