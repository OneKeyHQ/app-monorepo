import { useSyncExternalStore } from 'react';

import {
  buildSupportContext,
  supportContextToText,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import type {
  ISupportContext,
  ISupportContextInput,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { onSupportIdentityChange } from './supportIdentity';

// Memory of the UI runtime only: nothing here is stored, logged or put in a
// route. An entry outlives a remount of its page (app lock), and is gone with
// the page, another identity or the app.
export type ISupportContextEntry = {
  id: string;
  key: string;
  context: ISupportContext;
  text: string;
  // One for the life of the entry, so that no retry is a second message.
  clientId: string;
  createdAt?: number;
  status: 'waiting' | 'sending' | 'failed' | 'dismissed' | 'sent';
  // A request went out: the next one first looks for its message.
  attempted: boolean;
  // Where it is, or was tried. Without one it was to start a conversation.
  conversationId?: string;
  // Diagnostic logs along with it: ticked, then allowed with the send button.
  // They go out once this is sent.
  logs?: 'ticked' | 'allowed';
  // Opened again after it was sent: its message comes into view.
  locate?: boolean;
};

const entries = new Map<string, ISupportContextEntry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function patchEntry(id: string, patch: Partial<ISupportContextEntry>) {
  const entry = entries.get(id);
  if (!entry) return;
  entries.set(id, { ...entry, ...patch });
  notify();
}

export function updateSupportContext(
  id: string,
  patch: Partial<ISupportContextEntry>,
) {
  // Sent is final, whatever a late answer of its request says.
  if (entries.get(id)?.status === 'sent') return;
  // A card that was put away takes the consent to the logs with it.
  patchEntry(
    id,
    patch.status === 'dismissed' ? { ...patch, logs: undefined } : patch,
  );
}

// True once, when this was sent and the user wants the logs to follow.
export function takeSupportContextLogs(id: string) {
  const entry = entries.get(id);
  if (entry?.status !== 'sent' || !entry.logs) return false;
  patchEntry(id, { logs: undefined });
  return entry.logs === 'allowed';
}

export const finishLocatingSupportContext = (id: string) =>
  patchEntry(id, { locate: false });

// Shows a card that the user closed again.
export function restoreSupportContext(id: string) {
  const entry = entries.get(id);
  if (entry?.status === 'dismissed')
    updateSupportContext(id, {
      status: entry.attempted ? 'failed' : 'waiting',
    });
}

// Where support opens for this context: its page when it is still there, the
// conversation that already has it, or one that the page finds (see
// SupportConversation).
export function openSupportContext(input: ISupportContextInput, app: string) {
  const context = buildSupportContext(input, app);
  const text = supportContextToText(context);
  const known = [...entries.values()].findLast(
    (entry) => entry.key === input.key,
  );
  // Sent, and changed since (another status, say): asks again as a new card.
  if (known && (known.status !== 'sent' || known.text === text)) {
    if (known.status === 'sent') patchEntry(known.id, { locate: true });
    // The page may show newer data by now. What went out must not change.
    else if (!known.attempted)
      updateSupportContext(known.id, { context, text });
    restoreSupportContext(known.id);
    return { composeId: known.id, conversationId: known.conversationId };
  }
  const id = generateUUID();
  entries.set(id, {
    id,
    key: input.key,
    context,
    text,
    clientId: generateUUID(),
    status: 'waiting',
    attempted: false,
  });
  return { composeId: id, conversationId: undefined };
}

// The page closed. One that went out, or may have, is still known, so that the
// same thing opened again finds its message and is not sent twice.
export function leaveSupportContext(id: string) {
  if (!entries.get(id)?.attempted) entries.delete(id);
}

export function clearSupportContexts() {
  entries.clear();
  notify();
}
onSupportIdentityChange(clearSupportContexts);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// A request for it went out. It stays where that was, so that a retry finds it.
export const wasSupportContextAttempted = (id: string) =>
  !!entries.get(id)?.attempted;

export function useSupportContext(id?: string) {
  const read = () => (id ? entries.get(id) : undefined);
  return useSyncExternalStore(subscribe, read, read);
}
