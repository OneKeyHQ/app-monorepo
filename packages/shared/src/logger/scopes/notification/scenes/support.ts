import type { INotificationPushMessageInfo } from '@onekeyhq/shared/types/notification';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export type ISupportConversationIdSource =
  | 'extras.params'
  | 'data'
  | 'payload'
  | undefined;

export type ISupportOpenBranch = 'rn-conversation' | 'rn-messages' | 'rn-home';

// OK-66809: temporary support-reply routing diagnostics for the QA build.
export class SupportScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  supportReplyReceived({
    conversationId,
    conversationIdSource,
    msgId,
  }: {
    conversationId: string | undefined;
    conversationIdSource: ISupportConversationIdSource;
    msgId: string | undefined;
  }) {
    return {
      hasConversationId: !!conversationId,
      conversationIdSource,
      hasMessageId: !!msgId,
    };
  }

  // Fires for every notification click before mode routing, so a payload that
  // never reaches the support command (old-version payload, missing mode/payload)
  // is still visible in the logs, together with its source.
  @LogToLocal({ level: 'info' })
  supportReplyClicked({
    mode,
    hasPayload,
    isFromNotificationClick,
  }: {
    mode: string | number | undefined;
    hasPayload: boolean;
    isFromNotificationClick: boolean;
  }) {
    return { mode, hasPayload, isFromNotificationClick };
  }

  @LogToLocal({ level: 'info' })
  supportReplyQueued({
    conversationId,
    hasSourceNodeId,
    opensExpandTab,
  }: {
    conversationId: string | undefined;
    hasSourceNodeId: boolean;
    opensExpandTab: boolean;
  }) {
    return {
      hasConversationId: !!conversationId,
      hasSourceNodeId,
      opensExpandTab,
    };
  }

  @LogToLocal({ level: 'info' })
  supportReplyClaimed({
    conversationId,
    hasPending,
  }: {
    conversationId: string | undefined;
    hasPending: boolean;
  }) {
    return { hasConversationId: !!conversationId, hasPending };
  }

  @LogToLocal({ level: 'info' })
  supportReplyBranch({
    conversationId,
    selectedBranch,
  }: {
    conversationId: string | undefined;
    selectedBranch: ISupportOpenBranch;
  }) {
    return { hasConversationId: !!conversationId, selectedBranch };
  }
  // OK-67112: temporary unread-dot diagnostics. Counts and states only:
  // no message, conversation or user identifiers, and no error text.
  @LogToLocal({ level: 'info' })
  supportReplyPushReceived({
    pushSource,
    isDuplicate,
  }: {
    pushSource: INotificationPushMessageInfo['pushSource'];
    isDuplicate: boolean;
  }) {
    return { pushSource, isDuplicate };
  }
}
