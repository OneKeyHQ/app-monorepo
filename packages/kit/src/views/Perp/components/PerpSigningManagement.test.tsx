/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { RawIntlProvider, createIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { OneKeyLocalError, UserCancel } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import messages from '@onekeyhq/shared/src/locale/json/zh_CN.json';

import { showPerpSigningManagementDialog } from './PerpSigningManagement';

const mockClose = jest.fn();
const mockCheck = jest.fn<Promise<void>, [unknown]>();
const mockEnable = jest.fn();
const mockDeposit = jest.fn();
const mockList = jest.fn<Promise<typeof agents>, [unknown]>();
const mockActiveAgent = jest.fn<Promise<typeof activeAgent | null>, []>();
const mockRevoke = jest.fn<Promise<void>, [unknown]>();
let mockTheme: 'light' | 'dark' = 'light';
let mockMode: 'main' | 'agent' = 'agent';
let mockFunded = true;
let mockFocused = true;
let mockSelecting = false;
let mockStatusPending = false;
let mockHasStatus = true;
let mockAccountId = 'hd-1';
let mockAddress = '0xabc';
let mockLocked = false;
let mockMd = true;
let mockContent: React.JSX.Element;
let mockListLayout: {
  onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
  onContentSizeChange?: (width: number, height: number) => void;
};

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDev: true },
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => mockTheme,
}));
jest.mock('@onekeyhq/components', () => {
  type IProps = {
    children?: ReactNode;
    bg?: string;
    borderTopWidth?: string;
    borderTopColor?: string;
    minHeight?: number;
    maxHeight?: number;
    testID?: string;
    onPress?: () => void;
    disabled?: boolean;
    loading?: boolean;
    variant?: string;
    size?: string;
    py?: string;
    hitSlop?: number;
    color?: string;
  };
  const Box = ({
    children,
    size,
    testID,
    onPress,
    bg,
    borderTopWidth,
    borderTopColor,
    minHeight,
    maxHeight,
  }: IProps) =>
    onPress ? (
      <button type="button" data-testid={testID} data-bg={bg} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div
        data-testid={testID}
        data-size={size}
        data-bg={bg}
        data-border-top-width={borderTopWidth}
        data-border-top-color={borderTopColor}
        style={{ minHeight, maxHeight }}
      >
        {children}
      </div>
    );
  const Button = ({
    children,
    bg,
    minHeight,
    testID,
    onPress,
    disabled,
    loading,
    variant,
    py,
    hitSlop,
    color,
  }: IProps) => (
    <button
      type="button"
      data-testid={testID}
      onClick={onPress}
      disabled={disabled}
      aria-busy={loading}
      data-bg={bg}
      data-variant={variant}
      style={{ minHeight }}
      data-py={py}
      data-hit-slop={hitSlop}
      data-color={color}
    >
      {children}
    </button>
  );
  return {
    Dialog: {
      show: ({ renderContent }: { renderContent: React.JSX.Element }) => {
        mockContent = renderContent;
      },
      Header: Box,
      Icon: Box,
      ScrollView: (props: IProps & typeof mockListLayout) => {
        mockListLayout = props;
        return <Box {...props} />;
      },
      Title: Box,
    },
    Button,
    LottieView: ({
      source,
      autoPlay,
      loop,
    }: {
      source: unknown;
      autoPlay: boolean;
      loop: boolean;
    }) =>
      source ===
        require('@onekeyhq/kit/assets/animations/lottie-swap-done.json') &&
      autoPlay &&
      !loop ? (
        <div data-testid="swap-success-animation" />
      ) : null,
    Progress: ({ value }: { value: number }) => (
      <progress max={100} value={value} />
    ),
    HeightTransition: Box,
    Empty: ({
      title,
      illustration,
    }: {
      title: string;
      illustration: string;
    }) => <div data-illustration={illustration}>{title}</div>,
    NavBackButton: ({
      accessibilityLabel,
      disabled,
      onPress,
    }: IProps & { accessibilityLabel: string }) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
      />
    ),
    Toast: { success: jest.fn() },
    SegmentControl: ({
      onChange,
      options,
    }: {
      onChange: (value: string) => void;
      options: { value: string; disabled?: boolean }[];
    }) => (
      <>
        {['main', 'agent'].map((mode) => (
          <button
            type="button"
            key={mode}
            disabled={options.find((o) => o.value === mode)?.disabled}
            onClick={() => onChange(mode)}
          >
            {mode}
          </button>
        ))}
      </>
    ),
    useDialogInstance: () => ({ close: mockClose }),
    useMedia: () => ({ md: mockMd }),
    useSafeAreaInsets: () => ({ bottom: 0 }),
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Icon: () => null,
    Skeleton: () => <div data-testid="skeleton" />,
    Spinner: () => null,
    Divider: () => null,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => undefined,
    useDeferredPromise: () => ({ resolve: jest.fn(), reset: jest.fn() }),
    buildDeferredPromise: jest.requireActual<
      typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
    >('../../../../../components/src/hooks/useDeferredPromise')
      .buildDeferredPromise,
    useNetInfo: () => ({}),
  };
});
jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ height: 844 }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger',
  () => ({
    useAccountSelectorTrigger: () => ({ activeAccount: { ready: true } }),
  }),
);
jest.mock('../../Onboarding/hooks/useToOnBoardingPage', () => ({
  useToOnBoardingPage: jest.fn(),
}));
jest.mock('../hooks/usePerpsAccountScopedCacheAddress', () => ({
  useIsPerpsAccountSelectionResolved: () => !mockSelecting,
}));
jest.mock('../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: 'div',
}));
jest.mock('../PerpsProviderMirror', () => ({ PerpsProviderMirror: 'div' }));
jest.mock('./PerpDialogLayout', () => ({
  usePerpDialogButtonSize: () => 'medium',
}));
jest.mock('../utils/styleUtils', () => ({
  getTradingButtonStyleValues: () => ({}),
}));
jest.mock('../hooks/useEnableTradingWithDepositFallback', () => ({
  useEnableTradingWithDepositFallback: () => mockEnable,
  useHandleEnableTradingPostStatus: () => mockDeposit,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [
    { accountId: mockAccountId, accountAddress: mockAddress },
  ],
  usePerpsActiveAccountStatusAtom: () => [
    {
      canTrade: mockFunded,
      details: mockHasStatus
        ? { activatedOk: mockFunded, signingMode: mockMode }
        : undefined,
    },
  ],
  usePerpsAccountLoadingInfoAtom: () => [
    {
      selectAccountLoading: mockSelecting,
      enableTradingStatusPending: mockStatusPending,
    },
  ],
  useHyperLiquidAgentPasswordStatusAtom: () => [
    { requiresPasswordSetupOrVerify: mockLocked },
  ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      refreshHyperLiquidAgentPasswordStatus: async () => ({}),
    },
    serviceHyperliquid: {
      listExtraAgents: (options: unknown) => mockList(options),
      getActiveAgentInfo: () => mockActiveAgent(),
      revokeExtraAgent: (target: unknown) => mockRevoke(target),
      checkPerpsAccountStatus: (options: unknown) => mockCheck(options),
    },
  },
}));

const agents = [
  { name: 'one', address: '0x111' },
  { name: 'two', address: '0x222' },
  { name: 'three', address: '0x333' },
];
const activeAgent = {
  agentAddress: agents[0].address,
  agentName: agents[0].name,
  validUntil: null,
};
const intl = createIntl({ locale: 'zh-CN', messages });

const countSkeleton = () =>
  within(screen.getByTestId('perp-signing-all-agents')).queryByTestId(
    'skeleton',
  );

function expectBatchProgress(percent: number) {
  expect(screen.queryByTestId('swap-success-animation')).toBeNull();
  expect(screen.getByRole('progressbar').getAttribute('value')).toBe(
    String(percent),
  );
  expect(screen.queryByTestId('perp-signing-agent-list')).toBeNull();
  for (const { name, address } of agents) {
    expect(screen.queryByText(name)).toBeNull();
    expect(screen.queryByText(new RegExp(address))).toBeNull();
  }
}

function open() {
  showPerpSigningManagementDialog(intl);
  const { rerender } = render(
    <RawIntlProvider value={intl}>{mockContent}</RawIntlProvider>,
  );
  // The mocked account atoms need an explicit render to publish a mode change.
  return (selecting = false) => {
    mockSelecting = selecting;
    rerender(
      <RawIntlProvider value={{ ...intl }}>{mockContent}</RawIntlProvider>,
    );
  };
}

async function confirmSwitch(refreshAccount: () => void) {
  const button = await screen.findByText(
    messages.perp_switch_and_enable__action,
  );
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  await act(async () => {
    fireEvent.click(button);
  });
  refreshAccount();
  await screen.findByText(messages['global.enabled']);
  expect(mockClose).not.toHaveBeenCalled();
}

async function reviewMainSwitch() {
  const refreshAccount = open();
  fireEvent.click(screen.getByText('main'));
  await waitFor(() =>
    expect(
      screen.getByTestId('perp-signing-enable').hasAttribute('disabled'),
    ).toBe(false),
  );
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByTestId('perp-signing-switch-revoke')).toBeNull();
  fireEvent.click(screen.getByText(messages.perp_switch_and_enable__action));
  expect(screen.getByTestId('perp-signing-switch-keep')).toBeTruthy();
  expect(screen.getByTestId('perp-signing-switch-revoke')).toBeTruthy();
  expect(mockEnable).not.toHaveBeenCalled();
  expect(mockRevoke).not.toHaveBeenCalled();
  return refreshAccount;
}

async function switchAndRevoke() {
  const refreshAccount = await reviewMainSwitch();
  await act(async () => {
    fireEvent.click(screen.getByTestId('perp-signing-switch-revoke'));
  });
  return refreshAccount;
}

describe('Perps trading signer dialog', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockMode = 'agent';
    mockTheme = 'light';
    mockSelecting = false;
    mockStatusPending = false;
    mockHasStatus = true;
    mockAccountId = 'hd-1';
    mockAddress = '0xabc';
    mockLocked = false;
    mockMd = true;
    mockFunded = true;
    mockFocused = true;
    mockList.mockResolvedValue(agents);
    mockActiveAgent.mockResolvedValue(activeAgent);
    mockEnable.mockImplementation(
      async ({ signing }: { signing: { mode: 'main' | 'agent' } }) => {
        mockMode = signing.mode;
        return {
          shouldContinue: true,
          status: { details: { signingMode: mockMode } },
        };
      },
    );
  });

  it.each([
    ['light', '$bgSubdued'],
    ['dark', '$bgStrong'],
  ] as const)(
    'uses the %s dialog card background for both wallet tabs and the management row',
    async (theme, bg) => {
      mockTheme = theme;
      open();
      const signingMethod = await screen.findByText(
        messages.perp_agent_signing__desc,
      );
      expect(signingMethod.closest('[data-bg]')?.getAttribute('data-bg')).toBe(
        bg,
      );
      expect(
        screen.getByTestId('perp-signing-all-agents').getAttribute('data-bg'),
      ).toBe(bg);
      fireEvent.click(screen.getByText('main'));
      const mainMethod = await screen.findByText(
        messages.perp_main_signing__desc,
      );
      expect(mainMethod.closest('[data-bg]')?.getAttribute('data-bg')).toBe(bg);
      fireEvent.click(screen.getByText('agent'));
      fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
      const revoke = await screen.findByTestId('perp-signing-revoke-one');
      expect(revoke.getAttribute('data-bg')).toBe(
        theme === 'dark' ? '$neutral5' : null,
      );
      expect(revoke.getAttribute('data-py')).toBe('$px');
      expect(revoke.style.minHeight).toBe('24px');
      expect(
        within(revoke)
          .getByText(messages['global.revoke'])
          .getAttribute('data-size'),
      ).toBe('$bodySmMedium');
      expect(
        Number(revoke.getAttribute('data-hit-slop')),
      ).toBeGreaterThanOrEqual(12);
    },
  );

  it('keeps the switch available and never revokes if switching was canceled', async () => {
    mockEnable.mockResolvedValueOnce({ shouldContinue: false });
    await switchAndRevoke();
    await screen.findByTestId('perp-signing-switch-revoke');
    expect(screen.getByTestId('perp-signing-switch-keep')).toBeTruthy();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('describes agent management without main wallet status and locks other actions during revocation', async () => {
    mockMode = 'main';
    const revocation = Promise.withResolvers<void>();
    mockRevoke.mockReturnValueOnce(revocation.promise);
    open();
    fireEvent.click(screen.getByText('agent'));
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    const revoke = await screen.findByTestId('perp-signing-revoke-one');
    expect(screen.getByText(messages.perp_manage_agents__desc)).toBeTruthy();
    expect(
      screen.queryByText(
        `${messages.perp_main_wallet__title} · ${messages['global.enabled']}`,
      ),
    ).toBeNull();
    expect(revoke.getAttribute('data-variant')).toBe('secondary');
    fireEvent.click(revoke);
    expect(revoke.getAttribute('aria-busy')).toBe('true');
    const back = screen.getByRole('button', { name: messages['global.back'] });
    expect(back.hasAttribute('disabled')).toBe(true);
    const other = screen.getByTestId('perp-signing-revoke-two');
    expect(other.hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByTestId('perp-signing-revoke-all').hasAttribute('disabled'),
    ).toBe(true);
    expect(mockRevoke).toHaveBeenCalledTimes(1);
    expect(mockRevoke).toHaveBeenCalledWith(
      expect.objectContaining({
        agentName: agents[0].name,
        agentAddress: agents[0].address,
      }),
    );
    mockList.mockResolvedValue(agents.slice(1));
    await act(async () => revocation.resolve());
    expect(screen.queryByTestId('perp-signing-revoke-one')).toBeNull();
    expect(other.hasAttribute('disabled')).toBe(false);
    expect(back.hasAttribute('disabled')).toBe(false);
    fireEvent.click(back);
    expect(screen.getByText(messages.perp_agent_signing__desc)).toBeTruthy();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('keeps the address row and a title for an unnamed agent', async () => {
    mockList.mockResolvedValue([{ name: '', address: '0x1234567890abcdef' }]);
    open();
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    const address = await screen.findByText(messages['global.address']);
    expect(address.nextElementSibling?.textContent).toBe('0x123456…abcdef');
    expect(
      address.closest('[data-bg]')?.firstElementChild?.textContent,
    ).toContain(messages.perp_agent_wallet__title);
  });

  it.each([
    { page: 'list', md: true },
    { page: 'list', md: false },
    { page: 'switch', md: true },
    { page: 'switch', md: false },
  ])(
    'bounds the $page list and replaces it with progress when revoking (md=$md)',
    async ({ page, md }) => {
      mockMd = md;
      const many = Array.from({ length: 12 }, (_, i) => ({
        name: `wallet-${i}`,
        address: `0x${i}`,
      }));
      mockList.mockResolvedValue(many);
      if (page === 'list') {
        open();
        fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
      } else {
        await reviewMainSwitch();
      }
      await screen.findByText('wallet-11');
      const list = screen.getByTestId('perp-signing-agent-list');
      expect(within(list).getAllByText(/^wallet-/)).toHaveLength(12);
      expect(within(list).getByText('wallet-0').getAttribute('data-size')).toBe(
        '$bodyMdMedium',
      );
      for (const field of [
        messages['global.address'],
        messages.tx_confirm_order_valid_until__title,
      ]) {
        const [label] = within(list).getAllByText(field);
        expect(label.getAttribute('data-size')).toBe('$bodyMd');
        expect(label.nextElementSibling?.getAttribute('data-size')).toBe(
          '$bodyMdMedium',
        );
      }
      expect(parseInt(list.style.maxHeight, 10)).toBeLessThanOrEqual(330);
      expect(
        parseInt(list.parentElement?.style.maxHeight ?? '', 10),
      ).toBeLessThanOrEqual(844 * 0.65 - 90);
      const description = screen.getByText(
        page === 'list'
          ? messages.perp_manage_agents__desc
          : intl.formatMessage(
              { id: ETranslations.perp_switch_main_revoke__desc },
              { count: 12 },
            ),
      );
      const action = screen.getByTestId(
        page === 'list'
          ? 'perp-signing-revoke-all'
          : 'perp-signing-switch-revoke',
      );
      expect(list.contains(description)).toBe(false);
      expect(list.contains(action)).toBe(false);
      const footer = list.nextElementSibling;
      expect(footer?.contains(action)).toBe(true);
      expect(footer?.contains(description)).toBe(page === 'switch');
      expect(footer?.getAttribute('data-border-top-width')).toBe('$px');
      const divider = () => footer?.getAttribute('data-border-top-color');
      const resize = (height: number) =>
        act(() =>
          mockListLayout.onLayout?.({ nativeEvent: { layout: { height } } }),
        );
      const contentSize = (height: number) =>
        act(() => mockListLayout.onContentSizeChange?.(320, height));
      expect(divider()).toBe('$transparent');
      contentSize(1400);
      expect(divider()).toBe('$transparent');
      resize(300);
      expect(divider()).toBe('$borderSubdued');
      contentSize(300);
      expect(divider()).toBe('$transparent');
      resize(240);
      expect(divider()).toBe('$borderSubdued');
      contentSize(120);
      expect(divider()).toBe('$transparent');
      const seventh = Promise.withResolvers<void>();
      mockRevoke.mockImplementation(() =>
        mockRevoke.mock.calls.length === 7
          ? seventh.promise
          : Promise.resolve(),
      );
      await act(async () => {
        fireEvent.click(action);
      });
      expect(mockRevoke).toHaveBeenCalledTimes(7);
      expectBatchProgress(50);
      expect(screen.queryByText(/^wallet-/)).toBeNull();
      expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
        '6/12',
      );
      mockList.mockResolvedValue([]);
      await act(async () => seventh.resolve());
      expect(screen.getByText(messages.perp_agents_revoked__msg)).toBeTruthy();
    },
  );

  it.each(['list', 'switch'])(
    'keeps progress at zero until the only wallet confirms revocation from %s',
    async (page) => {
      const confirmation = Promise.withResolvers<void>();
      const verification = Promise.withResolvers<typeof agents>();
      mockList
        .mockResolvedValueOnce([agents[0]])
        .mockReturnValueOnce(verification.promise);
      mockRevoke.mockReturnValueOnce(confirmation.promise);
      if (page === 'list') {
        open();
        fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
        fireEvent.click(await screen.findByTestId('perp-signing-revoke-all'));
      } else {
        await switchAndRevoke();
      }
      await screen.findByTestId('perp-signing-stop-revoke');
      expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
        '0/1',
      );
      expectBatchProgress(0);
      expect(screen.getByText(messages['global.revoke'])).toBeTruthy();
      expect(screen.queryByTestId('perp-signing-revoke-done')).toBeNull();
      await act(async () => confirmation.resolve());
      expect(screen.getByText(messages.global_checking)).toBeTruthy();
      expectBatchProgress(100);
      expect(screen.queryByTestId('perp-signing-revoke-done')).toBeNull();
      await act(async () => verification.resolve([]));
      expect(screen.getByText(messages.perp_agent_revoked__msg)).toBeTruthy();
      expect(screen.getByTestId('swap-success-animation')).toBeTruthy();
      expect(screen.queryByText(messages.perp_main_signing__desc)).toBeNull();
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(mockRevoke).toHaveBeenCalledTimes(1);
    },
  );

  it('waits for the current wallet then stops the standalone batch without another signature', async () => {
    const first = Promise.withResolvers<void>();
    mockMode = 'main';
    mockRevoke.mockReturnValueOnce(first.promise);
    open();
    fireEvent.click(screen.getByText('agent'));
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    fireEvent.click(await screen.findByTestId('perp-signing-revoke-all'));
    const stop = await screen.findByTestId('perp-signing-stop-revoke');
    expect(screen.getByText(messages['global.revoke'])).toBeTruthy();
    expect(
      screen.queryByText(
        `${messages.perp_main_wallet__title} · ${messages['global.enabled']}`,
      ),
    ).toBeNull();
    expectBatchProgress(0);
    expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
      '0/3',
    );
    expect(stop.textContent).toBe(messages.perp_stop_after_wallet__action);
    fireEvent.click(stop);
    expect(stop.textContent).toBe(messages.perp_revoke_stopping__msg);
    expectBatchProgress(0);
    expect(stop.hasAttribute('disabled')).toBe(true);
    mockList.mockResolvedValue(agents.slice(1));
    await act(async () => first.resolve());
    expect(
      (await screen.findByTestId('perp-signing-continue-revoke')).textContent,
    ).toBe(
      intl.formatMessage(
        { id: ETranslations.perp_continue_revoke__action },
        { count: 2 },
      ),
    );
    expect(
      screen.getByText(
        intl.formatMessage(
          { id: ETranslations.perp_revoke_stopped__msg },
          { count: 1, total: 3 },
        ),
      ),
    ).toBeTruthy();
    expectBatchProgress(33);
    expect(mockEnable).not.toHaveBeenCalled();
    expect(mockRevoke).toHaveBeenCalledTimes(1);
    const second = Promise.withResolvers<void>();
    mockRevoke.mockReturnValueOnce(second.promise);
    mockList.mockResolvedValue([]);
    fireEvent.click(screen.getByTestId('perp-signing-continue-revoke'));
    await screen.findByTestId('perp-signing-stop-revoke');
    expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
      '1/3',
    );
    expectBatchProgress(33);
    await act(async () => second.resolve());
    expect(screen.getByText(messages.perp_agents_revoked__msg)).toBeTruthy();
    expect(mockRevoke).toHaveBeenCalledTimes(agents.length);
    agents.forEach(({ address }, index) => {
      expect(mockRevoke).toHaveBeenNthCalledWith(
        index + 1,
        expect.objectContaining({ agentAddress: address }),
      );
    });
    expect(mockEnable).not.toHaveBeenCalled();
  });

  it('only shows the illustrated empty state after a successful list check', async () => {
    mockList.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([]);
    open();
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    const retry = await screen.findByTestId('perp-signing-list-retry');
    expect(
      screen.queryByText(messages.perp_no_authorized_agents__msg),
    ).toBeNull();
    fireEvent.click(retry);
    const empty = await screen.findByText(
      messages.perp_no_authorized_agents__msg,
    );
    expect(empty.getAttribute('data-illustration')).toBe('WalletOpen');
    expect(screen.queryByText(messages.perp_manage_agents__desc)).toBeNull();
    expect(screen.queryByTestId('perp-signing-revoke-all')).toBeNull();
  });

  it('shows a single success message before returning to the empty agent list', async () => {
    mockList.mockResolvedValue([agents[0]]);
    open();
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    const revokeAll = await screen.findByTestId('perp-signing-revoke-all');
    mockList.mockResolvedValue([]);
    fireEvent.click(revokeAll);
    await screen.findByText(messages.perp_agent_revoked__msg);
    expect(
      screen.queryByText(messages.perp_no_authorized_agents__msg),
    ).toBeNull();
    expect(screen.queryByText(messages.perp_main_signing__desc)).toBeNull();
    expect(screen.queryByText(agents[0].name)).toBeNull();
    fireEvent.click(screen.getByTestId('perp-signing-revoke-done'));
    expect(screen.queryByText(messages.perp_manage_agents__desc)).toBeNull();
    expect(
      screen.getByText(messages.perp_no_authorized_agents__msg),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: messages['global.back'] }),
    ).toBeTruthy();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('shows verified completion when the last response is lost but a fresh list is empty', async () => {
    mockRevoke
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => {
        mockList.mockResolvedValue([]);
        throw new OneKeyLocalError('receipt lost');
      });
    await switchAndRevoke();
    expect(mockClose).not.toHaveBeenCalled();
    expect(screen.getByText(messages.perp_agents_revoked__msg)).toBeTruthy();
    expect(screen.getByTestId('perp-signing-revoke-done')).toBeTruthy();
    expect(mockRevoke).toHaveBeenCalledTimes(3);
  });

  it('refreshes a stale result without resending acknowledged revocations', async () => {
    await switchAndRevoke();
    const refresh = await screen.findByTestId('perp-signing-main-list-retry');
    expect(screen.queryByTestId('perp-signing-continue-revoke')).toBeNull();
    expectBatchProgress(0);
    const result = Promise.withResolvers<typeof agents>();
    mockList.mockReturnValueOnce(result.promise);
    fireEvent.click(refresh);
    expect(screen.getByText(messages.global_checking)).toBeTruthy();
    await act(async () => result.resolve([]));
    expect(screen.getByText(messages.perp_agents_revoked__msg)).toBeTruthy();
    expect(mockRevoke).toHaveBeenCalledTimes(3);
    expect(mockEnable).toHaveBeenCalledTimes(1);
  });

  it('preserves the verified count when a previously acknowledged wallet is still authorized on retry', async () => {
    mockRevoke
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new UserCancel());
    await switchAndRevoke();
    const retry = await screen.findByTestId('perp-signing-continue-revoke');
    expectBatchProgress(0);
    const second = Promise.withResolvers<void>();
    mockRevoke.mockReturnValueOnce(second.promise);
    fireEvent.click(retry);
    await screen.findByTestId('perp-signing-stop-revoke');
    expectBatchProgress(0);
    expect(mockRevoke).toHaveBeenLastCalledWith(
      expect.objectContaining({ agentAddress: agents[1].address }),
    );
    mockList.mockResolvedValue([agents[0]]);
    await act(async () => second.resolve());
    expectBatchProgress(67);
  });

  it('counts confirmed removals and never signs for replacement or new agents on retry', async () => {
    mockRevoke.mockResolvedValueOnce(undefined).mockImplementationOnce(() => {
      mockList.mockResolvedValue([
        agents[2],
        { name: 'two', address: '0x999' },
      ]);
      throw new OneKeyLocalError('receipt lost');
    });
    await switchAndRevoke();
    const retry = await screen.findByTestId('perp-signing-continue-revoke');
    expectBatchProgress(67);
    expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
      '2/3',
    );
    expect(mockClose).not.toHaveBeenCalled();
    mockList.mockResolvedValue([{ name: 'two', address: '0x999' }]);
    await act(async () => {
      fireEvent.click(retry);
    });
    await screen.findByTestId('perp-signing-revoke-done');
    expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
      '3/3',
    );
    expectBatchProgress(100);
    expect(screen.queryByText(messages.perp_agents_revoked__msg)).toBeNull();
    expect(
      screen.getByText(
        intl.formatMessage(
          { id: ETranslations.perp_other_agents_authorized__msg },
          { count: 1 },
        ),
      ),
    ).toBeTruthy();
    expect(mockRevoke).toHaveBeenCalledTimes(3);
    expect(mockRevoke).toHaveBeenLastCalledWith(
      expect.objectContaining({ agentAddress: '0x333' }),
    );
    expect(screen.queryByTestId('perp-signing-continue-revoke')).toBeNull();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it.each([
    ['device', new UserCancel(), ETranslations.perp_agents_revoked_count__msg],
    ['external', { code: 4001 }, ETranslations.perp_agents_revoked_count__msg],
    [
      'WalletConnect',
      { code: 5000 },
      ETranslations.perp_agents_revoked_count__msg,
    ],
    [
      'pending removal',
      new OneKeyLocalError('User has pending agent removal'),
      ETranslations.perp_revoke_incomplete__msg,
    ],
  ] as const)(
    'stops on %s and only shows an incomplete status for failures',
    async (_, error, id) => {
      mockRevoke.mockRejectedValueOnce(error);
      await switchAndRevoke();
      await screen.findByTestId('perp-signing-continue-revoke');
      expect(mockRevoke).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('perp-signing-progress').textContent).toBe(
        intl.formatMessage({ id }, { count: 0, total: 3 }),
      );
    },
  );

  it('shows only the verified count after retrying a canceled batch check', async () => {
    mockRevoke.mockResolvedValueOnce(undefined).mockImplementationOnce(() => {
      mockList.mockRejectedValueOnce(new Error('offline'));
      throw Object.assign(new Error('cancel'), {
        className: 'HardwareUserCancelFromOutside',
      });
    });
    await switchAndRevoke();
    const retry = await screen.findByTestId('perp-signing-main-list-retry');
    expect(screen.getByTestId('perp-signing-progress').textContent).toBe(
      messages.perp_revoke_verification_failed__msg,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByTestId('perp-signing-continue-revoke')).toBeNull();
    mockList.mockResolvedValue(agents.slice(1));
    fireEvent.click(retry);
    await screen.findByTestId('perp-signing-continue-revoke');
    expectBatchProgress(33);
    expect(screen.getByTestId('perp-signing-progress').textContent).toBe(
      intl.formatMessage(
        { id: ETranslations.perp_agents_revoked_count__msg },
        { count: 1, total: 3 },
      ),
    );
    expect(mockRevoke).toHaveBeenCalledTimes(2);
  });

  it.each(['agent', 'main'] as const)(
    'switches away from %s before funding without starting a deposit or enabling trading',
    async (mode) => {
      mockFunded = false;
      mockMode = mode;
      const target = mode === 'main' ? 'agent' : 'main';
      open();
      fireEvent.click(screen.getByText(target));
      await act(async () => {
        fireEvent.click(screen.getByTestId('perp-signing-enable'));
      });
      expect(mockClose).not.toHaveBeenCalled();
      expect(mockCheck).toHaveBeenCalledWith({
        signing: { accountId: 'hd-1', accountAddress: '0xabc', mode: target },
      });
      expect(mockEnable).not.toHaveBeenCalled();
      expect(mockDeposit).not.toHaveBeenCalled();
      expect(Toast.success).not.toHaveBeenCalled();
    },
  );

  it('shows a newly authorized agent when switching from main fails after approval', async () => {
    mockMode = 'main';
    mockList.mockResolvedValueOnce([]).mockResolvedValue([agents[0]]);
    mockActiveAgent.mockResolvedValueOnce(null);
    mockEnable.mockResolvedValueOnce({ shouldContinue: false });
    open();
    fireEvent.click(screen.getByText('agent'));
    await screen.findByText(messages.perp_no_authorized_agents__msg);
    expect(
      screen.getByText(messages.perp_switch_and_enable__action),
    ).toBeTruthy();
    // A signing prompt can still cover the dialog when enablement returns.
    mockFocused = false;
    await act(async () => {
      fireEvent.click(screen.getByTestId('perp-signing-enable'));
    });
    mockFocused = true;
    expect(mockEnable).toHaveBeenCalledTimes(1);
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true }),
    );
    expect(screen.getByText(/0x111/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    expect(screen.getByTestId('perp-signing-revoke-all')).toBeTruthy();
    expect(screen.getByText(/0x111/)).toBeTruthy();
  });

  it('locks an external wallet to the agent tab', async () => {
    mockAccountId = 'external--60--0xabc';
    await act(async () => {
      open();
    });
    expect(screen.getByText('main').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('agent').hasAttribute('disabled')).toBe(false);
  });

  it('only manages agents on the agent tab and offers switching back from main', async () => {
    mockMode = 'main';
    await act(async () => {
      open();
    });
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(messages.perp_manage_agents__action)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByTestId('perp-signing-enable').textContent).toBe(
      messages['global.enabled'],
    );
    fireEvent.click(screen.getByText('agent'));
    await screen.findByText(/0x111/);
    expect(screen.getByText(messages.perp_manage_agents__action)).toBeTruthy();
    expect(screen.getByTestId('perp-signing-enable').textContent).toBe(
      messages.perp_switch_and_enable__action,
    );
  });

  it.each([true, false])(
    'keeps both tabs at the standard text size and reserves the full agent panel (md=%s)',
    async (md) => {
      mockMd = md;
      mockMode = 'main';
      mockList.mockResolvedValue([]);
      const current = Promise.withResolvers<typeof activeAgent | null>();
      mockActiveAgent.mockReturnValueOnce(current.promise);
      await act(async () => {
        open();
      });
      const expectPanel = () => {
        const label = screen.getByText(messages.perp_signing_method__title);
        expect(label.getAttribute('data-size')).toBe('$bodyMd');
        expect(label.nextElementSibling?.getAttribute('data-size')).toBe(
          '$bodyMdMedium',
        );
        const panel = label.closest<HTMLElement>('[style*="min-height"]');
        expect(panel?.style.minHeight).toBe('156px');
        expect(
          screen.queryByText(messages.tx_confirm_order_valid_until__title),
        ).toBeNull();
      };
      expectPanel();
      fireEvent.click(screen.getByText('agent'));
      expectPanel();
      expect(
        screen
          .getByText(messages.perp_manage_agents__action)
          .getAttribute('data-size'),
      ).toBe('$bodyMd');
      await act(async () => current.resolve(null));
      expect(
        screen.getByText(messages.perp_no_authorized_agents__msg),
      ).toBeTruthy();
      expectPanel();
    },
  );

  it('shows field placeholders without spinning the action on first open', async () => {
    mockAccountId = 'cold-open';
    const list = Promise.withResolvers<typeof agents>();
    const current = Promise.withResolvers<typeof activeAgent | null>();
    mockList.mockReturnValueOnce(list.promise);
    mockActiveAgent.mockReturnValueOnce(current.promise);
    open();
    expect(countSkeleton()).toBeTruthy();
    const button = screen.getByTestId('perp-signing-enable');
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () => list.resolve([]));
    expect(screen.getByTestId('perp-signing-all-agents').textContent).toContain(
      '0',
    );
    await act(async () => current.resolve(null));
    expect(
      screen.getByText(messages.perp_no_authorized_agents__msg),
    ).toBeTruthy();
  });

  it('previews the same account on reopen but only acts on refreshed data', async () => {
    mockAccountId = 'warm-open';
    await act(async () => {
      open();
    });
    cleanup();
    const list = Promise.withResolvers<typeof agents>();
    const current = Promise.withResolvers<typeof activeAgent | null>();
    mockList.mockReturnValueOnce(list.promise);
    mockActiveAgent.mockReturnValueOnce(current.promise);
    open();
    expect(screen.getByText(/0x111/)).toBeTruthy();
    expect(screen.getByTestId('perp-signing-all-agents').textContent).toContain(
      '3',
    );
    expect(countSkeleton()).toBeNull();
    expect(screen.queryByTestId('perp-signing-agent-action')).toBeNull();
    const button = screen.getByTestId('perp-signing-enable');
    expect(button.getAttribute('aria-busy')).toBe('false');
    fireEvent.click(button);
    expect(mockEnable).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('main'));
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () => {
      list.resolve([agents[1]]);
      current.resolve({ ...activeAgent, agentAddress: agents[1].address });
    });
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true }),
    );
    fireEvent.click(button);
    expect(screen.queryByText(/0x111/)).toBeNull();
    expect(screen.getByText(/0x222/)).toBeTruthy();
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('drops a cached address as soon as it disappears from the live list', async () => {
    mockAccountId = 'removed-agent';
    await act(async () => {
      open();
    });
    cleanup();
    const current = Promise.withResolvers<typeof activeAgent | null>();
    mockList.mockResolvedValueOnce([]);
    mockActiveAgent.mockReturnValueOnce(current.promise);
    await act(async () => {
      open();
    });
    expect(screen.queryByText(/0x111/)).toBeNull();
    expect(screen.getByTestId('perp-signing-all-agents').textContent).toContain(
      '0',
    );
    await act(async () => current.resolve(null));
    expect(
      screen.getByText(messages.perp_no_authorized_agents__msg),
    ).toBeTruthy();
  });

  it.each(['account', 'address', 'lock', 'expiry'])(
    'does not reuse a signing preview after a change in %s',
    async (change) => {
      mockAccountId = `preview-${change}`;
      await act(async () => {
        open();
      });
      cleanup();
      if (change === 'account') mockAccountId = 'different-account';
      if (change === 'address') mockAddress = '0xdef';
      if (change === 'lock') mockLocked = true;
      const now = Date.now();
      const clock = jest
        .spyOn(Date, 'now')
        .mockReturnValue(now + (change === 'expiry' ? 31_000 : 0));
      try {
        open();
        expect(screen.queryByText(/0x111/)).toBeNull();
        expect(countSkeleton()).toBeTruthy();
        await waitFor(() => expect(countSkeleton()).toBeNull());
      } finally {
        clock.mockRestore();
      }
    },
  );

  it('reuses fresh wallet data when browsing tabs and still reviews all agents', async () => {
    await act(async () => {
      open();
    });
    for (const mode of ['main', 'agent', 'main']) {
      fireEvent.click(screen.getByText(mode));
      const button = screen.getByTestId('perp-signing-enable');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.hasAttribute('disabled')).toBe(mode === 'agent');
    }
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(mockActiveAgent).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(messages.perp_switch_and_enable__action));
    for (const agent of agents) {
      expect(screen.getByText(agent.name)).toBeTruthy();
    }
    expect(mockEnable).not.toHaveBeenCalled();
  });

  it('checks a stale empty list before allowing a switch to main', async () => {
    mockList.mockResolvedValueOnce([]);
    await act(async () => {
      open();
    });
    const updated = Promise.withResolvers<typeof agents>();
    mockList.mockReturnValueOnce(updated.promise);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    try {
      fireEvent.click(screen.getByText('main'));
      const button = screen.getByTestId('perp-signing-enable');
      expect(button.hasAttribute('disabled')).toBe(true);
      fireEvent.click(button);
      expect(mockEnable).not.toHaveBeenCalled();
      await act(async () => updated.resolve(agents));
      expect(mockList).toHaveBeenLastCalledWith(
        expect.objectContaining({ forceRefresh: true }),
      );
      fireEvent.click(button);
      expect(screen.getByTestId('perp-signing-switch-revoke')).toBeTruthy();
      expect(mockEnable).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('previews all agents and lets the user go back without signing', async () => {
    await reviewMainSwitch();
    for (const agent of agents) {
      expect(screen.getByText(agent.name)).toBeTruthy();
    }
    expect(screen.queryByTestId('perp-signing-enable')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: messages['global.back'] }),
    );
    expect(
      screen.getByText(messages.perp_switch_and_enable__action),
    ).toBeTruthy();
    expect(screen.getByText(messages.perp_main_signing__desc)).toBeTruthy();
    expect(mockEnable).not.toHaveBeenCalled();
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it.each([
    [1, messages.perp_revoke_agent_access__action],
    [3, messages.perp_revoke_all_access__action],
  ] as const)(
    'asks about revoking access below the card for %s agent(s)',
    async (count, action) => {
      mockAccountId = "hw-1--m/44'/60'/0'/0/0";
      mockList.mockResolvedValue(agents.slice(0, count));
      await reviewMainSwitch();
      const question = screen.getByText(
        intl.formatMessage(
          { id: ETranslations.perp_switch_main_revoke__desc },
          { count },
        ),
      );
      const cards = agents
        .slice(0, count)
        .map(({ name }) => screen.getByText(name).closest('[data-bg]'));
      expect(new Set(cards).size).toBe(count);
      expect(screen.getAllByText(messages['global.address'])).toHaveLength(
        count,
      );
      cards.forEach((card, index) => {
        expect(card?.firstElementChild?.textContent).toContain(
          agents[index].name,
        );
      });
      expect(
        screen.getAllByText(messages.tx_confirm_order_valid_until__title),
      ).toHaveLength(count);
      expect(screen.queryByTestId('perp-signing-revoke-one')).toBeNull();
      const footer = screen.getByTestId(
        'perp-signing-agent-list',
      ).nextElementSibling;
      expect(footer?.firstElementChild).toBe(question);

      const keep = screen.getByTestId('perp-signing-switch-keep');
      const revoke = screen.getByTestId('perp-signing-switch-revoke');
      expect(keep.textContent).toBe(messages.perp_keep_agent_access__action);
      expect(keep.nextElementSibling).toBe(revoke);
      expect(keep.getAttribute('data-variant')).toBe('secondary');
      expect(revoke.getAttribute('data-variant')).toBe('primary');
      expect(revoke.hasAttribute('data-color')).toBe(false);
      expect(revoke.textContent).toBe(action);
    },
  );

  it('can stop after the current wallet when revoking during a switch', async () => {
    const first = Promise.withResolvers<void>();
    mockRevoke.mockReturnValueOnce(first.promise);
    const refreshAccount = await switchAndRevoke();
    refreshAccount();
    expect(screen.getByText(messages['global.revoke'])).toBeTruthy();
    expect(
      screen.queryByText(
        `${messages.perp_main_wallet__title} · ${messages['global.enabled']}`,
      ),
    ).toBeNull();
    fireEvent.click(await screen.findByTestId('perp-signing-stop-revoke'));
    mockList.mockResolvedValue(agents.slice(1));
    await act(async () => first.resolve());
    expect(mockRevoke).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        intl.formatMessage(
          { id: ETranslations.perp_revoke_stopped__msg },
          { count: 1, total: 3 },
        ),
      ),
    ).toBeTruthy();
    expectBatchProgress(33);
    expect(screen.getByTestId('perp-signing-continue-revoke')).toBeTruthy();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('switches to main with no revoke option when no agents exist', async () => {
    mockList.mockResolvedValue([]);
    const refreshAccount = open();
    fireEvent.click(screen.getByText('main'));
    await waitFor(() =>
      expect(
        screen.getByTestId('perp-signing-enable').hasAttribute('disabled'),
      ).toBe(false),
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
    await confirmSwitch(refreshAccount);
    expect(Toast.success).toHaveBeenCalledWith({
      title: messages.perp_main_signing_enabled__msg,
    });
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('keeps switching separate from a failed agent lookup', async () => {
    mockList.mockRejectedValue(new Error('offline'));
    const refreshAccount = open();
    fireEvent.click(screen.getByText('main'));
    await screen.findByTestId('perp-signing-main-list-retry');
    expect(screen.queryByRole('checkbox')).toBeNull();
    await confirmSwitch(refreshAccount);
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('switches to main and keeps every authorization when asked', async () => {
    const refreshAccount = await reviewMainSwitch();
    await act(async () => {
      fireEvent.click(screen.getByTestId('perp-signing-switch-keep'));
    });
    refreshAccount();
    await screen.findByText(messages['global.enabled']);
    expect(screen.queryByText(messages.perp_manage_agents__action)).toBeNull();
    expect(screen.queryByTestId('perp-signing-switch-keep')).toBeNull();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockEnable).toHaveBeenCalledWith(
      expect.objectContaining({
        signing: { accountId: 'hd-1', accountAddress: '0xabc', mode: 'main' },
      }),
    );
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it.each(['main', 'agent'] as const)(
    'keeps the agent card and loading button through activation from %s',
    async (mode) => {
      mockMode = mode;
      mockActiveAgent.mockResolvedValue(null);
      mockList.mockResolvedValue([]);
      const approval = Promise.withResolvers<void>();
      mockEnable.mockImplementationOnce(async () => {
        await approval.promise;
        return {
          shouldContinue: true,
          status: { details: { signingMode: 'agent' } },
        };
      });
      const refresh = open();
      if (mode === 'main') fireEvent.click(screen.getByText('agent'));
      await screen.findByText(messages.perp_no_authorized_agents__msg);
      const button = screen.getByTestId('perp-signing-enable');
      fireEvent.click(button);
      expect(mockEnable).toHaveBeenCalledTimes(1);
      const expectEnabling = () => {
        expect(screen.getByTestId('perp-signing-enable')).toBe(button);
        expect(button.getAttribute('aria-busy')).toBe('true');
        expect(button.textContent).toBe(
          messages.perp_enabling_agent_signing__msg,
        );
        expect(button.hasAttribute('disabled')).toBe(true);
        expect(
          screen.getByText(messages.perp_agent_signing__desc),
        ).toBeTruthy();
        expect(screen.queryByText(messages.perp_main_signing__desc)).toBeNull();
      };
      mockStatusPending = true;
      refresh(true);
      expectEnabling();
      mockHasStatus = false;
      refresh();
      expectEnabling();
      expect(
        screen.getByText(messages.perp_no_authorized_agents__msg),
      ).toBeTruthy();
      mockHasStatus = true;
      mockMode = 'main';
      refresh();
      fireEvent.click(screen.getByText('main'));
      fireEvent.click(button);
      expectEnabling();
      expect(mockEnable).toHaveBeenCalledTimes(1);
      mockMode = 'agent';
      mockActiveAgent.mockResolvedValue(activeAgent);
      mockStatusPending = false;
      await act(async () => refresh());
      expectEnabling();
      const updatedList = Promise.withResolvers<typeof agents>();
      mockList.mockReturnValueOnce(updatedList.promise);
      expect(Toast.success).not.toHaveBeenCalled();
      await act(async () => approval.resolve());
      expectEnabling();
      await act(async () => updatedList.resolve(agents));
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.textContent).toBe(messages['global.enabled']);
      expect(screen.getByText(/0x111/)).toBeTruthy();
      expect(Toast.success).toHaveBeenCalledTimes(1);
      expect(Toast.success).toHaveBeenCalledWith({
        title: messages.perp_agent_signing_enabled__msg,
      });
    },
  );

  it('keeps the action label during a passive check and isolates pending approval by account', async () => {
    mockMode = 'main';
    const refresh = open();
    fireEvent.click(screen.getByText('agent'));
    await screen.findByText(/0x111/);
    mockStatusPending = true;
    refresh();
    expect(
      screen
        .getByText(messages.perp_switch_and_enable__action)
        .hasAttribute('disabled'),
    ).toBe(true);
    mockStatusPending = false;
    refresh();
    const approval = Promise.withResolvers<void>();
    mockEnable.mockReturnValueOnce(approval.promise);
    fireEvent.click(screen.getByText(messages.perp_switch_and_enable__action));
    expect(mockEnable).toHaveBeenCalledTimes(1);
    mockAccountId = 'hd-2';
    await act(async () => refresh());
    expect(screen.getByText(messages['global.enabled'])).toBeTruthy();
    await act(async () => approval.resolve());
    expect(screen.getByText(messages.perp_main_signing__desc)).toBeTruthy();
    expect(screen.queryByText(/0x111/)).toBeNull();
  });

  it('keeps the enabled agent tab open when switching back from main', async () => {
    mockMode = 'main';
    const refreshAccount = open();
    fireEvent.click(screen.getByText('agent'));
    await confirmSwitch(refreshAccount);
    expect(screen.getByTestId('perp-signing-all-agents')).toBeTruthy();
  });

  it('does not revoke when the returned signer is still the agent', async () => {
    mockEnable.mockResolvedValueOnce({
      shouldContinue: true,
      status: { details: { signingMode: 'agent' } },
    });
    await switchAndRevoke();
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('perp-signing-switch-revoke')).toBeTruthy();
  });

  it.each(['same', 'different'])(
    'pauses the batch during selection and resolves to the %s account',
    async (account) => {
      const first = Promise.withResolvers<void>();
      mockRevoke.mockReturnValueOnce(first.promise);
      const select = await switchAndRevoke();
      expect(mockRevoke).toHaveBeenCalledTimes(1);
      select(true);
      await act(async () => first.resolve());
      expect(mockRevoke).toHaveBeenCalledTimes(1);
      if (account === 'different') mockAccountId = 'hd-2';
      mockList.mockResolvedValue([]);
      await act(async () => select(false));
      if (account === 'different') {
        expect(mockRevoke).toHaveBeenCalledTimes(1);
        expect(mockClose).not.toHaveBeenCalled();
      } else {
        await screen.findByTestId('perp-signing-revoke-done');
        expect(mockClose).not.toHaveBeenCalled();
        expect(mockRevoke).toHaveBeenCalledTimes(agents.length);
        expect(mockList).toHaveBeenCalledTimes(2);
      }
    },
  );

  it('waits for main signing, revokes in sequence and keeps the verified result open', async () => {
    const switched = Promise.withResolvers<void>();
    const first = Promise.withResolvers<void>();
    const verified = Promise.withResolvers<typeof agents>();
    mockEnable.mockImplementationOnce(async () => {
      await switched.promise;
      mockMode = 'main';
      return {
        shouldContinue: true,
        status: { details: { signingMode: 'main' } },
      };
    });
    mockRevoke.mockReturnValueOnce(first.promise);
    const refreshAccount = await switchAndRevoke();
    expect(mockEnable).toHaveBeenCalledTimes(1);
    expect(mockRevoke).not.toHaveBeenCalled();
    expectBatchProgress(0);
    mockList.mockReturnValueOnce(verified.promise);
    expect(Toast.success).not.toHaveBeenCalled();
    await act(async () => switched.resolve());
    refreshAccount();
    expect(Toast.success).toHaveBeenCalledWith({
      title: messages.perp_main_signing_enabled__msg,
    });
    expect(mockRevoke).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve());
    expect(mockRevoke.mock.calls).toEqual(
      agents.map(({ name, address }) => [
        {
          accountId: 'hd-1',
          accountAddress: '0xabc',
          agentName: name,
          agentAddress: address,
        },
      ]),
    );
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true }),
    );
    expect(mockClose).not.toHaveBeenCalled();
    expect(screen.queryByTestId('swap-success-animation')).toBeNull();
    await act(async () => verified.resolve([]));
    expect(Toast.success).toHaveBeenCalledTimes(1);
    expect(mockClose).not.toHaveBeenCalled();
    expect(screen.getByText(messages.perp_agents_revoked__msg)).toBeTruthy();
    expect(screen.getByTestId('swap-success-animation')).toBeTruthy();
    expect(screen.queryByText(messages.perp_main_signing__desc)).toBeNull();
    fireEvent.click(screen.getByTestId('perp-signing-revoke-done'));
    expect(screen.queryByTestId('perp-signing-progress')).toBeNull();
    expect(screen.getByTestId('perp-signing-enable').textContent).toBe(
      messages['global.enabled'],
    );
    expect(mockClose).not.toHaveBeenCalled();
  });
});
