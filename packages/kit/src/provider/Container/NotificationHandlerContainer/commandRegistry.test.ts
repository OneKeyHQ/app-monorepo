import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ackNotificationRead } from '@onekeyhq/shared/src/utils/notificationsUtils';
import { ENotificationCommand } from '@onekeyhq/shared/types/notification';

import { whenAppUnlocked } from '../../../utils/passwordUtils';

import { executeNotificationCommand } from './commandRegistry';

const mockTakePending = jest.fn<
  Promise<{ conversationId?: string; readNotificationId?: string } | undefined>,
  [number?]
>();
const mockPlatformEnv = { isExtension: false, isExtensionUiExpandTab: false };

jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({
  ackNotificationRead: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isExtension() {
      return mockPlatformEnv.isExtension;
    },
    get isExtensionUiExpandTab() {
      return mockPlatformEnv.isExtensionUiExpandTab;
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNotification: {
      takePendingSupportConversation: (...args: [number?]) =>
        mockTakePending(...args),
    },
  },
}));
jest.mock('../../../utils/passwordUtils', () => ({
  whenAppUnlocked: jest.fn(),
}));

const context = {
  toInviteRewardPage: jest.fn(),
  openHardwareSalesOrderDetail: jest.fn(),
};

it('waits for order navigation and propagates the login lookup failure', async () => {
  const loginCheck = Promise.withResolvers<void>();
  const navigate = jest.fn<void, []>();
  const lookup = loginCheck.promise.then(navigate);
  const openHardwareSalesOrderDetail = jest
    .fn<Promise<void>, [string, boolean?]>()
    .mockReturnValueOnce(lookup)
    .mockImplementationOnce(async () => navigate());
  const openOrder = () =>
    executeNotificationCommand(
      ENotificationCommand.openHardwareSalesOrder,
      { ...context, openHardwareSalesOrderDetail },
      { orderId: 'fixture-order' },
    );

  const failure = new Error('Synthetic login lookup failure');
  const first = openOrder();
  loginCheck.reject(failure);
  await Promise.all([
    expect(first).rejects.toBe(failure),
    expect(lookup).rejects.toBe(failure),
  ]);
  expect(navigate).not.toHaveBeenCalled();

  await expect(openOrder()).resolves.toBe('handled');
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(openHardwareSalesOrderDetail.mock.calls.map(([id]) => id)).toEqual([
    'fixture-order',
    'fixture-order',
  ]);
});

it.each([undefined, '', ' ', {}, 42])(
  'declines unusable order ID %p',
  async (orderId) => {
    await expect(
      executeNotificationCommand(
        ENotificationCommand.openHardwareSalesOrder,
        context,
        { orderId },
        true,
      ),
    ).resolves.toBe('unsupported');
    expect(context.openHardwareSalesOrderDetail).not.toHaveBeenCalled();
  },
);

it.each(['unknown-command', 'toString'])(
  'reports unregistered command %s as unsupported',
  async (action) => {
    await expect(executeNotificationCommand(action, context)).resolves.toBe(
      'unsupported',
    );
  },
);

it.each([
  [false, 'skipped'],
  [undefined, 'handled'],
] as const)(
  'maps reward navigation result %s to %s',
  async (result, expected) => {
    const toInviteRewardPage = jest.fn().mockResolvedValue(result);
    await expect(
      executeNotificationCommand(
        ENotificationCommand.openRewardDistributionHistoryModal,
        { ...context, toInviteRewardPage },
        undefined,
        true,
      ),
    ).resolves.toBe(expected);
    expect(toInviteRewardPage).toHaveBeenCalledWith(
      { tab: 'invite', showRewardDistributionHistory: true },
      true,
    );
  },
);

function openSupport() {
  return executeNotificationCommand(
    ENotificationCommand.openSupportConversation,
    context,
  );
}

describe('support conversation notification command', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPlatformEnv.isExtension = false;
    mockPlatformEnv.isExtensionUiExpandTab = false;
  });

  it('claims and opens the conversation only after unlock', async () => {
    mockTakePending.mockResolvedValueOnce({
      conversationId: 'conversation-123',
    });
    let unlock: (() => void) | undefined;
    jest.mocked(whenAppUnlocked).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          unlock = resolve;
        }),
    );

    const result = openSupport();
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    expect(whenAppUnlocked).toHaveBeenCalledTimes(1);
    expect(mockTakePending).not.toHaveBeenCalled();
    expect(showIntercom).not.toHaveBeenCalled();

    unlock?.();
    await expect(result).resolves.toBe('handled');
    expect(showIntercom).toHaveBeenCalledWith({
      conversationId: 'conversation-123',
    });
  });

  it.each([true, false])(
    'settles a blocked support tap without opening or acknowledging it (blocked before unlock: %s)',
    async (initiallyBlocked) => {
      let canPresent = !initiallyBlocked;
      let unlock: () => void = () => {};
      if (!initiallyBlocked) {
        jest.mocked(whenAppUnlocked).mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              unlock = resolve;
            }),
        );
      }
      mockTakePending.mockResolvedValueOnce({
        conversationId: 'conversation-123',
        readNotificationId: 'unread',
      });
      const result = executeNotificationCommand(
        ENotificationCommand.openSupportConversation,
        {
          ...context,
          presentation: {
            canPresent: () => canPresent,
            onPresented: jest.fn(),
          },
        },
        { intentId: 12 },
      );
      canPresent = false;
      unlock();
      await result;

      expect(mockTakePending).toHaveBeenCalledWith(12);
      expect(showIntercom).not.toHaveBeenCalled();
      expect(ackNotificationRead).not.toHaveBeenCalled();
      if (initiallyBlocked) expect(whenAppUnlocked).not.toHaveBeenCalled();
    },
  );

  it('claims the default support entry without sending an undefined RPC argument', async () => {
    mockTakePending.mockResolvedValueOnce({});
    await expect(openSupport()).resolves.toBe('handled');
    expect(mockTakePending).toHaveBeenCalledWith();
    expect(whenAppUnlocked).toHaveBeenCalledTimes(1);
    expect(showIntercom).toHaveBeenCalledWith({ conversationId: undefined });
  });

  it('does nothing when no support request is pending', async () => {
    mockTakePending.mockResolvedValueOnce(undefined);
    await expect(openSupport()).resolves.toBe('handled');
    expect(showIntercom).not.toHaveBeenCalled();
  });

  it('routes a UI click to its source instead of every mounted foreground', async () => {
    mockPlatformEnv.isExtension = true;
    mockPlatformEnv.isExtensionUiExpandTab = true;
    await executeNotificationCommand(
      ENotificationCommand.openSupportConversation,
      context,
      { targetNodeId: 'another-runtime' },
    );
    expect(mockTakePending).not.toHaveBeenCalled();
    mockPlatformEnv.isExtensionUiExpandTab = false;
    mockTakePending.mockResolvedValueOnce({ conversationId: 'c' });
    await executeNotificationCommand(
      ENotificationCommand.openSupportConversation,
      context,
      { targetNodeId: appEventBus.nodeId },
    );
    expect(showIntercom).toHaveBeenCalledWith({ conversationId: 'c' });
  });

  it('leaves extension popups to the expand tab', async () => {
    mockPlatformEnv.isExtension = true;
    await expect(openSupport()).resolves.toBe('handled');
    expect(mockTakePending).not.toHaveBeenCalled();

    mockPlatformEnv.isExtensionUiExpandTab = true;
    mockTakePending.mockResolvedValueOnce({ conversationId: 'conversation-1' });
    await openSupport();
    expect(showIntercom).toHaveBeenCalledWith({
      conversationId: 'conversation-1',
    });
  });
});
