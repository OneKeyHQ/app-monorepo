import { isForceUpdateUiActive } from '@onekeyhq/kit/src/views/AppUpdate/hooks/forceUpdateSurfaces';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IInviteRewardRouteParams } from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { ENotificationCommand } from '@onekeyhq/shared/types/notification';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { whenAppUnlocked } from '../../../utils/passwordUtils';

type ICommandContext = {
  toInviteRewardPage: (
    params?: IInviteRewardRouteParams,
    isForegroundDelivery?: boolean,
  ) => Promise<boolean | void>;
  openHardwareSalesOrderDetail: (
    orderId: string,
    isForegroundDelivery?: boolean,
  ) => Promise<void>;
};

type INotificationCommandResult = 'handled' | 'skipped' | 'unsupported';

type ICommandHandler = (params: {
  context: ICommandContext;
  data?: Record<string, unknown>;
  isForegroundDelivery?: boolean;
}) => Promise<INotificationCommandResult>;

const notificationCommandRegistry: Record<string, ICommandHandler> = {
  // The validated conversation id waits in bg until a foreground claims it.
  [ENotificationCommand.openSupportConversation]: async ({ data }) => {
    // Route live UI clicks back to their source, without another wallet tab.
    // An unclaimed intent stays recoverable by a later expand-tab mount.
    if (platformEnv.isExtension) {
      const targetNodeId = data?.targetNodeId;
      if (
        targetNodeId
          ? targetNodeId !== appEventBus.nodeId
          : !platformEnv.isExtensionUiExpandTab
      ) {
        return 'handled';
      }
    }
    if (travelModeManager.isMaskingDataSync()) {
      return 'handled';
    }
    // Claim only after unlock so a foreground closed while locked keeps it.
    await whenAppUnlocked();
    if (travelModeManager.isMaskingDataSync()) {
      return 'handled';
    }
    const pending =
      await backgroundApiProxy.serviceNotification.takePendingSupportConversation();
    defaultLogger.notification.support.supportReplyClaimed({
      conversationId: pending?.conversationId,
      hasPending: !!pending,
    });
    if (!pending) {
      return 'handled';
    }
    if (isForceUpdateUiActive()) return 'skipped';
    await showIntercom({ conversationId: pending.conversationId });
    return 'handled';
  },
  [ENotificationCommand.openRewardDistributionHistoryModal]: async ({
    context,
    isForegroundDelivery,
  }) => {
    // Payout history belongs to the invite tab, so open it under that tab
    // rather than the one the user last left.
    const params: IInviteRewardRouteParams = {
      tab: 'invite',
      showRewardDistributionHistory: true,
    };
    const result = await context.toInviteRewardPage(
      params,
      isForegroundDelivery,
    );
    return result === false ? 'skipped' : 'handled';
  },
  [ENotificationCommand.openHardwareSalesOrder]: async ({
    context,
    data,
    isForegroundDelivery,
  }) => {
    const orderId = data?.orderId;
    if (typeof orderId !== 'string' || !orderId.trim()) {
      return 'unsupported';
    }
    await context.openHardwareSalesOrderDetail(orderId, isForegroundDelivery);
    return 'handled';
  },
};

export async function executeNotificationCommand(
  action: string,
  context: ICommandContext,
  data?: Record<string, unknown>,
  isForegroundDelivery?: boolean,
): Promise<INotificationCommandResult> {
  if (!Object.hasOwn(notificationCommandRegistry, action)) {
    return 'unsupported';
  }
  return notificationCommandRegistry[action]({
    context,
    data,
    isForegroundDelivery,
  });
}
