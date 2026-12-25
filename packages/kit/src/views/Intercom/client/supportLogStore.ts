import { useSyncExternalStore } from 'react';

import type {
  IIntercomConversation,
  IIntercomPart,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';

import { onSupportIdentityChange } from './supportIdentity';

export type ISupportLogStage =
  | 'preparing'
  | 'uploading'
  // Every byte is out; the server stores the file before it answers.
  | 'confirming'
  // Its message is next. An app lock or a message under way holds it.
  | 'uploaded'
  | 'sending'
  | 'sent'
  | 'uploadFailed'
  | 'rateLimited'
  | 'sendFailed';

// Memory of the UI runtime only, like supportContextStore: a job outlives its
// page and an app lock, and is gone with another identity or the app.
export type ISupportLogJob = {
  id: string;
  userId: string | null;
  // The page it was started on, when there was no conversation yet.
  pageKey?: string;
  conversationId?: string;
  stage: ISupportLogStage;
  percent?: number;
  // Goes up with every upload, so that one that was replaced is not heard.
  run: number;
  uploadedAt?: Date;
  // One for the life of the job, so that no retry is a second message.
  clientId: string;
  // Seconds, of the first try to send: the next one first looks for it.
  triedAt?: number;
  // The page is starting the conversation that this goes to.
  held?: boolean;
  // What was sent, for a page that is open.
  part?: IIntercomPart;
  conversation?: IIntercomConversation;
};

const jobs = new Map<string, ISupportLogJob>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export const getSupportLogJob = (id: string) => jobs.get(id);

export function updateSupportLogJob(
  id: string,
  patch: Partial<ISupportLogJob>,
) {
  const job = jobs.get(id);
  if (!job) return;
  jobs.set(id, { ...job, ...patch });
  notify();
}

type ISupportLogPlace = Pick<ISupportLogJob, 'pageKey' | 'conversationId'>;

export const findSupportLogJob = ({
  pageKey,
  conversationId,
}: ISupportLogPlace) =>
  [...jobs.values()].findLast((job) =>
    job.conversationId && conversationId
      ? job.conversationId === conversationId
      : !!pageKey && job.pageKey === pageKey,
  );

export function addSupportLogJob(job: ISupportLogJob) {
  // A conversation shows one: the last.
  const previous = findSupportLogJob(job);
  if (previous) jobs.delete(previous.id);
  jobs.set(job.id, job);
  notify();
}

// Its message is not sent any more. Bytes on their way still arrive.
export function removeSupportLogJob(id: string) {
  if (jobs.delete(id)) notify();
}

export function clearSupportLogJobs() {
  jobs.clear();
  notify();
}
onSupportIdentityChange(clearSupportLogJobs);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSupportLogJob(place: ISupportLogPlace) {
  const read = () => findSupportLogJob(place);
  return useSyncExternalStore(subscribe, read, read);
}
