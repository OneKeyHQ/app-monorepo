import { createIntercomMessengerSession } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  collectLogDigest,
  disposeLogDigest,
} from '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs';
import {
  isLogUploadRateLimitError,
  uploadLogsWithRetry,
} from '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/uploadLogsWithRetry';
import { buildDefaultFileBaseName } from '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/utils';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ILogDigest } from '@onekeyhq/shared/src/logger/types';
import { intercomMessageBlocks } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerModels';
import { supportContextToText } from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import { formatDateWithTimeZone } from '@onekeyhq/shared/src/utils/dateUtils';
import { getInstanceId } from '@onekeyhq/shared/src/utils/getInstanceId';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { findCreatedConversation, hasMessage } from './findConversation';
import { isIntercomLocked } from './lockState';
import {
  addSupportLogJob,
  findSupportLogJob,
  getSupportLogJob,
  updateSupportLogJob,
} from './supportLogStore';
import { whenIntercomUnlocked } from './whenIntercomUnlocked';

import type { ISupportLogJob } from './supportLogStore';

// Tells support where the uploaded file is. Runs with or without the page.
async function sendMessage(id: string) {
  const job = getSupportLogJob(id);
  if (!job?.uploadedAt || job.held) return;
  if (job.stage !== 'uploaded' && job.stage !== 'sendFailed') return;
  if (isIntercomLocked()) {
    updateSupportLogJob(id, { stage: 'uploaded' });
    void whenIntercomUnlocked().then(() => sendMessage(id));
    return;
  }
  const { userId, conversationId, clientId, uploadedAt, triedAt } = job;
  const createdAt = Math.floor(Date.now() / 1000);
  updateSupportLogJob(id, {
    stage: 'sending',
    triedAt: triedAt ?? createdAt,
  });
  try {
    // Support finds the file by the instance, and by the time which one it is.
    const instanceId = await getInstanceId();
    if (!instanceId) throw new OneKeyLocalError('Instance ID is unavailable');
    const session = await createIntercomMessengerSession(userId);
    const message = {
      clientId,
      createdAt,
      blocks: intercomMessageBlocks(
        supportContextToText({
          title: 'logs',
          fields: [
            { name: 'instanceId', value: instanceId },
            { name: 'uploadedAt', value: formatDateWithTimeZone(uploadedAt) },
          ],
        }),
      ),
    };
    // An earlier try may have arrived although it failed here.
    let sentTo;
    if (triedAt)
      sentTo = conversationId
        ? await session.getConversation(conversationId)
        : await findCreatedConversation(session, [
            { id: clientId, createdAt: triedAt },
          ]);
    // Another identity has cleared it meanwhile.
    if (!getSupportLogJob(id)) return;
    if (sentTo && hasMessage(sentTo, clientId)) {
      updateSupportLogJob(id, {
        stage: 'sent',
        conversationId: sentTo.id,
        conversation: sentTo,
        part: sentTo.parts.find((part) => part.clientId === clientId),
      });
    } else if (conversationId) {
      const part = await session.reply(conversationId, message);
      updateSupportLogJob(id, { stage: 'sent', part });
    } else {
      const conversation = await session.createConversation({
        message,
        open: await session.getOpen(),
      });
      updateSupportLogJob(id, {
        stage: 'sent',
        conversationId: conversation.id,
        conversation,
      });
    }
  } catch {
    updateSupportLogJob(id, { stage: 'sendFailed' });
    // The lock ended the session, not the user's wish to send it.
    if (isIntercomLocked()) void sendMessage(id);
  }
}

async function upload(id: string) {
  const run = (getSupportLogJob(id)?.run ?? 0) + 1;
  updateSupportLogJob(id, { run, stage: 'preparing', percent: undefined });
  const isCurrent = () => getSupportLogJob(id)?.run === run;
  const update = (patch: Partial<ISupportLogJob>) => {
    if (isCurrent()) updateSupportLogJob(id, patch);
  };
  const state: { digest?: ILogDigest } = {};
  try {
    await uploadLogsWithRetry({
      state,
      isCancelled: () => !isCurrent(),
      collectDigest: async () => {
        const digest = await collectLogDigest(buildDefaultFileBaseName());
        update({ stage: 'uploading' });
        return digest;
      },
      onProgress: (percent) =>
        update(
          percent === 100
            ? { stage: 'confirming' }
            : { stage: 'uploading', percent },
        ),
    });
    update({ stage: 'uploaded', uploadedAt: new Date() });
  } catch (error) {
    update({
      stage: isLogUploadRateLimitError(error) ? 'rateLimited' : 'uploadFailed',
    });
  } finally {
    if (state.digest)
      await disposeLogDigest(state.digest).catch(() => undefined);
  }
  if (isCurrent()) await sendMessage(id);
}

export const isSupportLogFailed = ({ stage }: ISupportLogJob) =>
  stage === 'uploadFailed' || stage === 'rateLimited' || stage === 'sendFailed';

export function startSupportLogUpload({
  userId,
  pageKey,
  conversationId,
}: Pick<ISupportLogJob, 'userId' | 'conversationId'> & { pageKey: string }) {
  const current = findSupportLogJob({ pageKey, conversationId });
  // Pressed twice, or asked for by a card while one is on its way.
  if (current && current.stage !== 'sent' && !isSupportLogFailed(current))
    return;
  const id = generateUUID();
  addSupportLogJob({
    id,
    userId,
    conversationId,
    pageKey: conversationId ? undefined : pageKey,
    stage: 'preparing',
    run: 0,
    clientId: generateUUID(),
  });
  void upload(id);
}

// Only what is missing: an uploaded file is not uploaded again.
export function retrySupportLog(id: string) {
  const stage = getSupportLogJob(id)?.stage;
  if (stage === 'sendFailed') void sendMessage(id);
  if (stage === 'uploadFailed' || stage === 'rateLimited') void upload(id);
}

// The page is about to start a conversation: the logs go into that one, not
// into a second one. Returns what ends the wait, with the conversation if
// there is one by then.
export function holdSupportLogs(pageKey: string) {
  const patch = (next: Partial<ISupportLogJob>) => {
    const job = findSupportLogJob({ pageKey });
    if (!job || job.conversationId) return;
    updateSupportLogJob(job.id, next);
    if (!next.held) void sendMessage(job.id);
  };
  patch({ held: true });
  return (conversationId?: string) => patch({ held: false, conversationId });
}
