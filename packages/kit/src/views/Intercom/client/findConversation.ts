import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IIntercomConversation,
  IIntercomMessengerSession,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';

export type ISentMessage = { id: string; createdAt?: number };

export const hasMessage = (conversation: IIntercomConversation, id: string) =>
  conversation.parts.some((part) => part.clientId === id);

// The conversation that any of these messages created without telling us.
export async function findCreatedConversation(
  session: IIntercomMessengerSession,
  messages: ISentMessage[],
) {
  const matches = (conversation: IIntercomConversation) =>
    messages.some(({ id }) => hasMessage(conversation, id));
  const since = Math.min(...messages.map(({ createdAt }) => createdAt ?? 0));
  let inbox = await session.listConversations();
  const visited = new Set<string>();
  for (;;) {
    for (const conversation of inbox.conversations) {
      if (matches(conversation)) return conversation;
      // The inbox may contain only the latest admin reply. Fetch recent threads
      // to find the original client UUID without ever replaying the write.
      if (!conversation.updatedAt || conversation.updatedAt >= since) {
        const full = await session.getConversation(conversation.id);
        if (matches(full)) return full;
      }
    }
    if (
      !inbox.hasMore ||
      (inbox.conversations.length > 0 &&
        inbox.conversations.every(
          (conversation) =>
            conversation.updatedAt > 0 && conversation.updatedAt < since,
        ))
    )
      return undefined;
    let cursor: string | undefined;
    if (inbox.nextPage !== undefined) cursor = `page:${inbox.nextPage}`;
    else if (inbox.before !== undefined) cursor = `before:${inbox.before}`;
    // An incomplete or looping scan must never authorize another creation.
    if (!cursor || visited.has(cursor))
      throw new OneKeyLocalError('Support conversation recovery is incomplete');
    visited.add(cursor);
    inbox = await session.listConversations(inbox);
  }
}
