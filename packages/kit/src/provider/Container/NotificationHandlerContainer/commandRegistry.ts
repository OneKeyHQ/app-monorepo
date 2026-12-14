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

type ICommandHandler = (params: {
  context: ICommandContext;
  data?: Record<string, unknown>;
  isForegroundDelivery?: boolean;
}) => boolean | void | Promise<boolean | void>;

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
        return;
      }
    }
    if (travelModeManager.isMaskingDataSync()) {
      return;
    }
    // Claim only after unlock so a foreground closed while locked keeps it.
    await whenAppUnlocked();
    if (travelModeManager.isMaskingDataSync()) {
      return;
    }
    const pending =
      await backgroundApiProxy.serviceNotification.takePendingSupportConversation();
    defaultLogger.notification.support.supportReplyClaimed({
      conversationId: pending?.conversationId,
      hasPending: !!pending,
    });
    if (!pending) {
      return;
    }
    await showIntercom({ conversationId: pending.conversationId });
  },
  [ENotificationCommand.openRewardDistributionHistoryModal]: ({
    context,
    isForegroundDelivery,
  }) => {
    // Payout history belongs to the invite tab, so open it under that tab
    // rather than the one the user last left.
    const params: IInviteRewardRouteParams = {
      tab: 'invite',
      showRewardDistributionHistory: true,
    };
    return context.toInviteRewardPage(params, isForegroundDelivery);
  },
  [ENotificationCommand.openHardwareSalesOrder]: ({
    context,
    data,
    isForegroundDelivery,
  }) => {
    const orderId = data?.orderId;
    if (typeof orderId !== 'string' || !orderId.trim()) {
      return false;
    }
    return context.openHardwareSalesOrderDetail(orderId, isForegroundDelivery);
  },
};

export async function executeNotificationCommand(
  action: string,
  context: ICommandContext,
  data?: Record<string, unknown>,
  isForegroundDelivery?: boolean,
): Promise<boolean> {
  if (!Object.hasOwn(notificationCommandRegistry, action)) {
    return false;
  }
  return (
    (await notificationCommandRegistry[action]({
      context,
      data,
      isForegroundDelivery,
    })) !== false
  );
}
