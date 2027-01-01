import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IIntercomPart } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';

import {
  clearSupportLogJobs,
  findSupportLogJob,
  removeSupportLogJob,
} from './supportLogStore';
import {
  holdSupportLogs,
  retrySupportLog,
  startSupportLogUpload,
} from './supportLogUpload';

type IUpload = {
  resolve: () => void;
  reject: (error: unknown) => void;
  onProgress: (percent: number | undefined) => void;
};
const mockUploads: IUpload[] = [];
let mockLocked = false;
const mockLockListeners = new Set<() => void>();
const mockSetLocked = (locked: boolean) => {
  mockLocked = locked;
  mockLockListeners.forEach((listener) => listener());
};

// Support as a server: a message is stored even when its answer is lost.
const threads = new Map<string, IIntercomPart[]>();
let mockLose = false;
let mockOffline = false;
const read = (id: string) => ({ id, updatedAt: 0, parts: threads.get(id) });
const mockStore = (id: string, message: { clientId: string }) => {
  if (mockOffline) throw new OneKeyLocalError('offline');
  const part = { ...message, id: message.clientId } as unknown as IIntercomPart;
  threads.set(id, [...(threads.get(id) ?? []), part]);
  if (mockLose) throw new OneKeyLocalError('answer lost');
  return part;
};
const mockSession = {
  getOpen: async () => ({}),
  getConversation: async (id: string) => read(id),
  listConversations: async () => ({
    conversations: [...threads.keys()].map(read),
  }),
  reply: async (id: string, message: { clientId: string }) =>
    mockStore(id, message),
  createConversation: async ({
    message,
  }: {
    message: { clientId: string };
  }) => {
    const id = `new-${threads.size}`;
    mockStore(id, message);
    return read(id);
  },
};
const mockCreateSession = jest.fn(async (_userId: string | null) => {
  if (mockLocked) throw new OneKeyLocalError('Support session changed');
  return mockSession;
});

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  createIntercomMessengerSession: (userId: string | null) =>
    mockCreateSession(userId),
}));
jest.mock('./lockState', () => ({ isIntercomLocked: () => mockLocked }));
jest.mock('./whenIntercomUnlocked', () => ({
  whenIntercomUnlocked: () =>
    new Promise<void>((resolve) => {
      mockLockListeners.add(() => {
        if (!mockLocked) resolve();
      });
    }),
}));
jest.mock('@onekeyhq/shared/src/utils/getInstanceId', () => ({
  getInstanceId: async () => 'install-1',
}));
jest.mock('@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs', () => ({
  collectLogDigest: async () => ({ sizeBytes: 1 }),
  disposeLogDigest: async () => undefined,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/uploadLogsWithRetry',
  () => ({
    uploadLogsWithRetry: async ({
      collectDigest,
      onProgress,
    }: Pick<IUpload, 'onProgress'> & { collectDigest: () => unknown }) => {
      await collectDigest();
      return new Promise<void>((resolve, reject) => {
        mockUploads.push({ resolve, reject, onProgress });
      });
    },
    isLogUploadRateLimitError: (error: { code?: number }) =>
      error.code === 12_001,
  }),
);

const PAGE = { userId: 'user', pageKey: 'page' };
const CHAT = { ...PAGE, conversationId: '1' };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const job = () => findSupportLogJob(CHAT);
const messages = () => [...threads.values()].flat();
const start = async (place: Parameters<typeof startSupportLogUpload>[0]) => {
  startSupportLogUpload(place);
  await flush();
};
const finishUpload = async () => {
  mockUploads.at(-1)?.resolve();
  await flush();
};

beforeEach(() => {
  clearSupportLogJobs();
  mockUploads.length = 0;
  mockLockListeners.clear();
  mockLocked = false;
  mockLose = false;
  mockOffline = false;
  mockCreateSession.mockClear();
  threads.clear();
  threads.set('1', []);
});

it('tells support the instance and the time, and nothing else', async () => {
  await start(CHAT);
  expect(job()?.stage).toBe('uploading');
  mockUploads[0].onProgress(45);
  expect(job()).toMatchObject({ stage: 'uploading', percent: 45 });
  mockUploads[0].onProgress(100);
  expect(job()?.stage).toBe('confirming');
  expect(messages()).toHaveLength(0);
  await finishUpload();
  expect(job()?.stage).toBe('sent');
  expect(messages()).toHaveLength(1);
  expect(messages()[0].blocks[0].text).toMatch(
    /^\[OneKey\] Diagnostic logs<br><br>Instance ID: install-1<br>Uploaded: \d{4}-\d\d-\d\d \d\d:\d\d GMT\S*$/,
  );
});

it('uploads once however often it is asked for', async () => {
  await start(CHAT);
  await start(CHAT);
  expect(mockUploads).toHaveLength(1);
  await finishUpload();
  expect(messages()).toHaveLength(1);
});

it.each([
  ['never arrived', false],
  ['arrived although its answer was lost', true],
])(
  'sends one message, without a second upload, when it %s',
  async (_, lose) => {
    mockLose = lose;
    mockOffline = !lose;
    await start(CHAT);
    await finishUpload();
    expect(job()?.stage).toBe('sendFailed');
    mockLose = false;
    mockOffline = false;
    retrySupportLog(job()?.id ?? '');
    retrySupportLog(job()?.id ?? '');
    await flush();
    expect(job()).toMatchObject({ stage: 'sent', part: expect.anything() });
    expect(messages()).toHaveLength(1);
    expect(mockUploads).toHaveLength(1);
  },
);

it('uploads again after a failure, and names a rate limit', async () => {
  await start(CHAT);
  mockUploads[0].reject({ code: 12_001 });
  await flush();
  expect(job()?.stage).toBe('rateLimited');
  retrySupportLog(job()?.id ?? '');
  await flush();
  mockUploads[1].reject(new Error('offline'));
  await flush();
  expect(job()?.stage).toBe('uploadFailed');
  retrySupportLog(job()?.id ?? '');
  await flush();
  // The first upload is not heard any more.
  mockUploads[0].onProgress(99);
  expect(job()?.percent).toBeUndefined();
  await finishUpload();
  expect(messages()).toHaveLength(1);
});

it('sends nothing after a cancel', async () => {
  await start(CHAT);
  removeSupportLogJob(job()?.id ?? '');
  await finishUpload();
  expect(messages()).toHaveLength(0);
});

it('waits for the app to be unlocked', async () => {
  await start(CHAT);
  mockSetLocked(true);
  await finishUpload();
  mockSetLocked(true);
  expect(job()?.stage).toBe('uploaded');
  expect(mockCreateSession).not.toHaveBeenCalled();
  mockSetLocked(false);
  await flush();
  expect(job()?.stage).toBe('sent');
  expect(messages()).toHaveLength(1);
});

it('sends it after the unlock when the lock came in between', async () => {
  await start(CHAT);
  mockCreateSession.mockImplementationOnce(async () => {
    mockSetLocked(true);
    throw new OneKeyLocalError('Support session changed');
  });
  await finishUpload();
  expect(job()?.stage).toBe('uploaded');
  mockSetLocked(false);
  await flush();
  expect(messages()).toHaveLength(1);
});

it('never reaches the conversation of another identity', async () => {
  await start(CHAT);
  clearSupportLogJobs();
  await finishUpload();
  expect(mockCreateSession).not.toHaveBeenCalled();
  // Signed out while its session was being opened.
  await start(CHAT);
  mockCreateSession.mockImplementationOnce(async () => {
    clearSupportLogJobs();
    return mockSession;
  });
  await finishUpload();
  expect(messages()).toHaveLength(0);
});

it('starts one conversation when nothing was written before', async () => {
  mockLose = true;
  await start(PAGE);
  await finishUpload();
  expect(findSupportLogJob(PAGE)?.stage).toBe('sendFailed');
  mockLose = false;
  retrySupportLog(findSupportLogJob(PAGE)?.id ?? '');
  await flush();
  expect(findSupportLogJob(PAGE)).toMatchObject({
    stage: 'sent',
    conversationId: 'new-1',
  });
  expect(messages()).toHaveLength(1);
});

it('goes into the conversation that the page is starting', async () => {
  await start(PAGE);
  const release = holdSupportLogs('page');
  await finishUpload();
  expect(messages()).toHaveLength(0);
  release('1');
  await flush();
  expect(threads.get('1')).toHaveLength(1);
  expect(threads.size).toBe(1);
});

it('does not show the logs of a conversation in the next one of its page', async () => {
  await start(CHAT);
  expect(findSupportLogJob(CHAT)).toBeDefined();
  expect(findSupportLogJob(PAGE)).toBeUndefined();
});
