/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { RawIntlProvider, createIntl } from 'react-intl';

import { OneKeyLocalError, UserCancel } from '@onekeyhq/shared/src/errors';
import messages from '@onekeyhq/shared/src/locale/json/zh_CN.json';

import { showPerpSigningManagementDialog } from './PerpSigningManagement';

const mockClose = jest.fn();
const mockCheck = jest.fn<Promise<void>, [unknown]>();
const mockEnable = jest.fn();
const mockDeposit = jest.fn();
const mockList = jest.fn<Promise<typeof agents>, [unknown]>();
const mockActiveAgent = jest.fn<Promise<typeof activeAgent | null>, []>();
const mockRevoke = jest.fn<Promise<void>, [unknown]>();
let mockMode: 'main' | 'agent' = 'agent';
let mockFunded = true;
let mockFocused = true;
let mockSelecting = false;
let mockAccountId = 'hd-1';
let mockContent: React.JSX.Element;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDev: true },
}));
jest.mock('@onekeyhq/components', () => {
  type IProps = {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    disabled?: boolean;
  };
  const Box = ({ children, testID, onPress }: IProps) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Dialog: {
      show: ({ renderContent }: { renderContent: React.JSX.Element }) => {
        mockContent = renderContent;
      },
      Header: Box,
      ScrollView: Box,
      Title: Box,
    },
    Button: ({ children, testID, onPress, disabled }: IProps) => (
      <button
        type="button"
        data-testid={testID}
        onClick={onPress}
        disabled={disabled}
      >
        {children}
      </button>
    ),
    SegmentControl: ({ onChange }: { onChange: (value: string) => void }) => (
      <>
        {['main', 'agent'].map((mode) => (
          <button type="button" key={mode} onClick={() => onChange(mode)}>
            {mode}
          </button>
        ))}
      </>
    ),
    useDialogInstance: () => ({ close: mockClose }),
    useMedia: () => ({ md: true }),
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    HeightTransition: Box,
    Icon: () => null,
    Skeleton: () => null,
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
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'div' },
  LayoutAnimationConfig: ({ children }: { children: ReactNode }) => children,
  FadeIn: { delay: () => ({ duration: () => undefined }) },
}));
jest.mock('@onekeyhq/kit/src/utils/motionTokens', () => ({
  MOTION_MICRO_MS: 100,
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
    { accountId: mockAccountId, accountAddress: '0xabc' },
  ],
  usePerpsActiveAccountStatusAtom: () => [
    {
      canTrade: mockFunded,
      details: { activatedOk: mockFunded, signingMode: mockMode },
    },
  ],
  usePerpsAccountLoadingInfoAtom: () => [
    { selectAccountLoading: mockSelecting },
  ],
  useHyperLiquidAgentPasswordStatusAtom: () => [{}],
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

function open() {
  showPerpSigningManagementDialog(intl);
  return render(<RawIntlProvider value={intl}>{mockContent}</RawIntlProvider>);
}
async function switchAndRevoke() {
  const { rerender } = open();
  fireEvent.click(screen.getByText('main'));
  const revoke = await screen.findByTestId('perp-signing-switch-revoke');
  await act(async () => {
    fireEvent.click(revoke);
  });
  return (selecting: boolean) => {
    mockSelecting = selecting;
    rerender(
      <RawIntlProvider value={{ ...intl }}>{mockContent}</RawIntlProvider>,
    );
  };
}

describe('Perps trading signer dialog', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockMode = 'agent';
    mockSelecting = false;
    mockAccountId = 'hd-1';
    mockFunded = true;
    mockFocused = true;
    mockList.mockResolvedValue(agents);
    mockActiveAgent.mockResolvedValue(activeAgent);
    mockEnable.mockResolvedValue({
      shouldContinue: true,
      status: { details: { signingMode: 'main' } },
    });
  });

  it('keeps both choices available and never revokes if switching was canceled', async () => {
    mockEnable.mockResolvedValueOnce({ shouldContinue: false });
    await switchAndRevoke();
    await screen.findByTestId('perp-signing-switch-revoke');
    expect(screen.getByTestId('perp-signing-enable')).toBeTruthy();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('waits for the current wallet then stops the standalone batch without another signature', async () => {
    const first = Promise.withResolvers<void>();
    mockRevoke.mockReturnValueOnce(first.promise);
    open();
    fireEvent.click(screen.getByTestId('perp-signing-all-agents'));
    fireEvent.click(await screen.findByTestId('perp-signing-revoke-all'));
    fireEvent.click(await screen.findByTestId('perp-signing-stop-revoke'));
    mockList.mockResolvedValue(agents.slice(1));
    await act(async () => first.resolve());
    await screen.findByTestId('perp-signing-continue-revoke');
    expect(screen.getByText(/Stopped.*1\/3/)).toBeTruthy();
    expect(mockRevoke).toHaveBeenCalledTimes(1);
  });

  it('closes when the last response is lost but a fresh list is empty', async () => {
    mockRevoke
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => {
        mockList.mockResolvedValue([]);
        throw new OneKeyLocalError('receipt lost');
      });
    await switchAndRevoke();
    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
    expect(mockRevoke).toHaveBeenCalledTimes(3);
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
    expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
      '2/3',
    );
    expect(mockClose).not.toHaveBeenCalled();
    mockList.mockResolvedValue([{ name: 'two', address: '0x999' }]);
    await act(async () => {
      fireEvent.click(retry);
    });
    await screen.findByTestId('perp-signing-revoke-done');
    expect(mockRevoke).toHaveBeenCalledTimes(3);
    expect(mockRevoke).toHaveBeenLastCalledWith(
      expect.objectContaining({ agentAddress: '0x333' }),
    );
    expect(screen.queryByTestId('perp-signing-continue-revoke')).toBeNull();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it.each([
    ['device', new UserCancel(), 'Canceled'],
    ['external', { code: 4001 }, 'Canceled'],
    ['WalletConnect', { code: 5000 }, 'Canceled'],
    [
      'pending removal',
      new OneKeyLocalError('User has pending agent removal'),
      'Incomplete',
    ],
  ] as const)(
    'stops on %s and reports the interruption',
    async (_, error, label) => {
      mockRevoke.mockRejectedValueOnce(error);
      await switchAndRevoke();
      await screen.findByTestId('perp-signing-continue-revoke');
      expect(mockRevoke).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
        label,
      );
    },
  );

  it('only rechecks after a verification error and preserves cancellation status', async () => {
    mockRevoke.mockImplementationOnce(() => {
      mockList.mockRejectedValueOnce(new Error('offline'));
      throw Object.assign(new Error('cancel'), {
        className: 'HardwareUserCancelFromOutside',
      });
    });
    await switchAndRevoke();
    const retry = await screen.findByTestId('perp-signing-main-list-retry');
    expect(screen.getByTestId('perp-signing-progress').textContent).toBe(
      'Unable to verify',
    );
    expect(screen.queryByTestId('perp-signing-continue-revoke')).toBeNull();
    fireEvent.click(retry);
    await screen.findByTestId('perp-signing-continue-revoke');
    expect(screen.getByTestId('perp-signing-progress').textContent).toContain(
      'Canceled',
    );
    expect(mockRevoke).toHaveBeenCalledTimes(1);
  });

  it.each(['agent', 'main'] as const)(
    'switches away from %s before funding without starting a deposit or enabling trading',
    async (mode) => {
      mockFunded = false;
      mockMode = mode;
      const target = mode === 'main' ? 'agent' : 'main';
      open();
      fireEvent.click(screen.getByText(target));
      fireEvent.click(screen.getByTestId('perp-signing-enable'));
      await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
      expect(mockCheck).toHaveBeenCalledWith({
        signing: { accountId: 'hd-1', accountAddress: '0xabc', mode: target },
      });
      expect(mockEnable).not.toHaveBeenCalled();
      expect(mockDeposit).not.toHaveBeenCalled();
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

  it('switches to main without revoking any agent when only Switch is pressed', async () => {
    open();
    fireEvent.click(screen.getByText('main'));
    await screen.findByTestId('perp-signing-switch-revoke');
    fireEvent.click(screen.getByTestId('perp-signing-enable'));
    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
    expect(mockEnable).toHaveBeenCalledWith(
      expect.objectContaining({
        signing: { accountId: 'hd-1', accountAddress: '0xabc', mode: 'main' },
      }),
    );
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('does not revoke when the returned signer is still the agent', async () => {
    mockEnable.mockResolvedValueOnce({
      shouldContinue: true,
      status: { details: { signingMode: 'agent' } },
    });
    await switchAndRevoke();
    expect(mockRevoke).not.toHaveBeenCalled();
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
        await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
        expect(mockRevoke).toHaveBeenCalledTimes(agents.length);
        expect(mockList).toHaveBeenCalledTimes(2);
      }
    },
  );

  it('waits for main signing, revokes in sequence and checks the live list before closing', async () => {
    const switched = Promise.withResolvers<void>();
    const first = Promise.withResolvers<void>();
    const verified = Promise.withResolvers<typeof agents>();
    mockEnable.mockImplementationOnce(async () => {
      await switched.promise;
      return {
        shouldContinue: true,
        status: { details: { signingMode: 'main' } },
      };
    });
    mockRevoke.mockReturnValueOnce(first.promise);
    await switchAndRevoke();
    expect(mockEnable).toHaveBeenCalledTimes(1);
    expect(mockRevoke).not.toHaveBeenCalled();
    mockList.mockReturnValueOnce(verified.promise);
    await act(async () => switched.resolve());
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
    await act(async () => verified.resolve([]));
    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
  });
});
