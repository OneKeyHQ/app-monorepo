/** @jest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';

import useLiteCard from './useLiteCard';

import type { CardInfo } from '@onekeyfe/react-native-lite-card';

jest.mock('./useLiteCard', () =>
  jest.requireActual<typeof import('./useLiteCard')>('./useLiteCard.tsx'),
);

jest.mock('@onekeyhq/components', () => ({
  Toast: { success: jest.fn() },
}));

type ICard = NonNullable<CardInfo>;
type IResult = {
  error: { code: number } | null;
  data: boolean | string | null;
  cardInfo: ICard | null;
};
const mockReadMnemonic = jest.fn<
  Promise<{ mnemonic: string; walletId: string }>,
  []
>();
const mockRead = jest.fn<Promise<IResult>, []>();
const mockWrite = jest.fn<Promise<IResult>, unknown[]>();
const mockDecision = jest.fn<
  Promise<'continue' | 'retry' | 'retryPin' | 'cancel'>,
  [
    {
      error?: { code: number } | null;
      cardInfo?: ICard | null;
      lastCardInfo?: ICard;
    },
  ]
>();
const mockPIN = jest.fn<Promise<string>, unknown[]>();
const mockBackupChoice = jest.fn<Promise<boolean>, [string]>();
const mockOverwrite = jest.fn<Promise<void>, []>();
const mockSuccess = jest.fn<void, []>();
const mockBackupResult = jest.fn<void, unknown[]>();
const mockUpdateBackup = jest.fn<Promise<void>, unknown[]>();
const mockEmit = jest.fn<void, unknown[]>();
const mockImport = jest.fn<Promise<IResult>, []>();
const mockChangePin = jest.fn<Promise<IResult>, unknown[]>();
const mockPinSuccess = jest.fn<void, []>();
const mockValidate = jest.fn<Promise<void>, []>();
const mockPushModal = jest.fn<void, unknown[]>();
const mockNFC = {
  checkNFCEnabledPermission: jest.fn(async () => undefined),
  createNFCConnection: <T,>(callback: () => Promise<T>) => callback,
  handlerLiteCardError: (params: Parameters<typeof mockDecision>[0]) =>
    mockDecision(params),
  hideNFCConnectDialog: jest.fn(),
};

jest.mock('./useNFC', () => ({
  __esModule: true,
  default: () => mockNFC,
  LiteCard: {
    getLiteInfo: () => mockRead(),
    setMnemonic: (...args: unknown[]) => mockWrite(...args),
    getMnemonicWithPin: () => mockImport(),
    changePin: (...args: unknown[]) => mockChangePin(...args),
  },
  CardErrors: { NotInitializedError: 4002 },
}));
jest.mock('./usePIN', () => ({
  __esModule: true,
  default: () => ({
    showPINFormDialog: (...args: unknown[]) => mockPIN(...args),
  }),
}));
jest.mock('./useReadMnemonic', () => ({
  __esModule: true,
  default: () => ({
    readMnemonicWithWalletId: () => mockReadMnemonic(),
  }),
}));
jest.mock('./useOperationDialog', () => ({
  __esModule: true,
  default: () => ({
    showBackupChoice: (action: string) => mockBackupChoice(action),
    showBackupOverwrittenDialog: () => mockOverwrite(),
    showBackupSuccessDialog: () => mockSuccess(),
    showChangePINSuccessDialog: () => mockPinSuccess(),
  }),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceLiteCardMnemonic: {
      encodeMnemonic: async () => 'encoded-fixture',
      decodeMnemonic: async () => 'decoded-fixture',
    },
    servicePassword: { encodeSensitiveText: async () => 'sensitive-fixture' },
    serviceAccount: {
      updateWalletBackupStatus: (...args: unknown[]) =>
        mockUpdateBackup(...args),
      validateMnemonic: () => mockValidate(),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  appEventBus: { emit: (...args: unknown[]) => mockEmit(...args) },
  EAppEventBusNames: { WalletUpdate: 'walletUpdate' },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    hardware: { liteCard: { diagnostic: jest.fn() } },
    setting: {
      page: {
        oneKeyLiteBackup: jest.fn(),
        oneKeyLiteBackupResult: (...args: unknown[]) =>
          mockBackupResult(...args),
        oneKeyLiteImportResult: jest.fn(),
      },
    },
    account: {
      wallet: { addWalletStarted: jest.fn(), walletAdded: jest.fn() },
    },
  },
}));

const freshCard = {
  cardVersion: 2,
  serialNum: 'fixture-card',
  hasBackup: false,
  isNewCard: true,
  pinRetryCount: 10,
};
const initializedCard = { ...freshCard, isNewCard: false };
const backedUpCard = { ...initializedCard, hasBackup: true };
const success = (cardInfo: ICard = freshCard) => ({
  error: null,
  data: true,
  cardInfo,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockReadMnemonic.mockResolvedValue({
    mnemonic: 'fixture',
    walletId: 'wallet',
  });
  mockBackupChoice.mockResolvedValue(true);
  mockPIN.mockResolvedValue('000000');
  mockDecision.mockImplementation(async ({ error, cardInfo, lastCardInfo }) => {
    if (
      lastCardInfo &&
      cardInfo &&
      cardInfo.serialNum !== lastCardInfo.serialNum
    )
      return 'cancel';
    return error ? 'retry' : 'continue';
  });
  mockRead.mockResolvedValue(success());
  mockWrite.mockResolvedValue(success());
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('binds the PIN change to the card that verified the old PIN', async () => {
  mockImport.mockResolvedValue({ ...success(backedUpCard), data: 'fixture' });
  mockChangePin.mockResolvedValue(success(backedUpCard));
  mockPIN
    .mockResolvedValueOnce('000000')
    .mockResolvedValueOnce('111111')
    .mockResolvedValueOnce('111111');
  const { result } = renderHook(() => useLiteCard());
  await result.current.changePIN();
  expect(mockChangePin).toHaveBeenCalledWith(
    '000000',
    '111111',
    backedUpCard.serialNum,
  );
  expect(mockPinSuccess).toHaveBeenCalledTimes(1);
});

it('does not report a successful PIN change when native rejects another card', async () => {
  mockImport.mockResolvedValue({ ...success(backedUpCard), data: 'fixture' });
  mockChangePin.mockResolvedValue({
    ...success({ ...backedUpCard, serialNum: 'other-card' }),
    error: { code: 2003 },
    data: false,
  });
  const { result } = renderHook(() => useLiteCard());
  await result.current.changePIN();
  expect(mockChangePin).toHaveBeenCalledWith(
    '000000',
    '000000',
    backedUpCard.serialNum,
  );
  expect(mockChangePin).toHaveBeenCalledTimes(1);
  expect(mockPinSuccess).not.toHaveBeenCalled();
});

it('resumes a V2 backup interrupted after PIN setup using the existing PIN', async () => {
  mockRead
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(success(initializedCard));
  mockWrite
    .mockResolvedValueOnce({
      cardInfo: null,
      data: null,
      error: { code: 4000 },
    })
    .mockResolvedValueOnce(success(backedUpCard));
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(true);
  expect(mockRead).toHaveBeenCalledTimes(2);
  expect(mockWrite.mock.calls).toEqual([
    ['encoded-fixture', '000000', false, 'fixture-card'],
    ['encoded-fixture', '000000', true, 'fixture-card'],
  ]);
  expect(mockOverwrite).not.toHaveBeenCalled();
  expect(mockBackupChoice).toHaveBeenCalledWith('resume');
  expect(mockPIN.mock.calls).toEqual([[true], [true, '000000'], [false]]);
  expect(mockSuccess).toHaveBeenCalledTimes(1);
  expect(mockUpdateBackup).toHaveBeenCalledTimes(1);
  expect(mockEmit).toHaveBeenCalledTimes(1);
  expect(mockBackupResult.mock.calls).toEqual([[{ isSuccess: true }]]);
});

it('waits for native completion before success state and ignores reentry', async () => {
  let finish: ((value: ReturnType<typeof success>) => void) | undefined;
  mockWrite.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result } = renderHook(() => useLiteCard());
  const pending = result.current.backupWallet();
  await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
  expect(mockBackupResult).not.toHaveBeenCalled();
  expect(mockSuccess).not.toHaveBeenCalled();
  await expect(result.current.backupWallet()).resolves.toBe(false);
  finish?.(success());
  await expect(pending).resolves.toBe(true);
  expect(mockBackupResult).toHaveBeenCalledTimes(1);
});

it('does not overwrite or mark backup when confirmation is cancelled', async () => {
  mockRead.mockResolvedValue(success({ ...backedUpCard, cardVersion: 1 }));
  mockOverwrite.mockRejectedValue(new Error('cancelled'));
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockWrite).not.toHaveBeenCalled();
  expect(mockUpdateBackup).not.toHaveBeenCalled();
  expect(mockBackupResult.mock.calls).toEqual([[{ isSuccess: false }]]);
});

it('keeps the first card identity across retries', async () => {
  mockWrite.mockResolvedValue({ ...success(), error: { code: 4001 } });
  mockRead
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(
      success({ ...initializedCard, serialNum: 'other-card' }),
    );
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockWrite).toHaveBeenCalledTimes(1);
  expect(mockSuccess).not.toHaveBeenCalled();
  expect(mockUpdateBackup).not.toHaveBeenCalled();
});

it('persists confirmed native success after unmount without showing success UI', async () => {
  let finish: ((value: ReturnType<typeof success>) => void) | undefined;
  mockWrite.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result, unmount } = renderHook(() => useLiteCard());
  const pending = result.current.backupWallet();
  await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
  unmount();
  finish?.(success());
  await expect(pending).resolves.toBe(false);
  expect(mockUpdateBackup).toHaveBeenCalledTimes(1);
  expect(mockUpdateBackup).toHaveBeenCalledWith({
    walletId: 'wallet',
    isBackedUp: true,
  });
  expect(mockSuccess).not.toHaveBeenCalled();
  expect(mockEmit).not.toHaveBeenCalled();
  expect(mockBackupResult.mock.calls).toEqual([[{ isSuccess: false }]]);
});

it.each<{
  outcome: string;
  writeResult: IResult;
  shouldPersist: boolean;
}>([
  { outcome: 'confirmed success', writeResult: success(), shouldPersist: true },
  {
    outcome: 'native error',
    writeResult: { ...success(), error: { code: 4001 } },
    shouldPersist: false,
  },
  {
    outcome: 'unsuccessful payload',
    writeResult: { ...success(), data: false },
    shouldPersist: false,
  },
  {
    outcome: 'different card',
    writeResult: success({ ...freshCard, serialNum: 'other-card' }),
    shouldPersist: false,
  },
])(
  'persists only confirmed writes after unmount cancels the NFC wait: $outcome',
  async ({ writeResult, shouldPersist }) => {
    let finishWrite: ((value: IResult) => void) | undefined;
    let cancelConnection: (() => void) | undefined;
    let nativeCompletion: Promise<unknown> | undefined;
    mockWrite.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishWrite = resolve;
        }),
    );
    jest.spyOn(mockNFC, 'createNFCConnection').mockImplementation(
      <T,>(callback: () => Promise<T>) =>
        () =>
          new Promise<T>((resolve, reject) => {
            cancelConnection = () =>
              reject(new Error('NFC operation cancelled'));
            const operation = callback();
            nativeCompletion = operation;
            void operation.then(resolve, reject);
          }),
    );
    const { result, unmount } = renderHook(() => useLiteCard());
    const pending = result.current.backupWallet();
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
    unmount();
    cancelConnection?.();
    await expect(pending).resolves.toBe(false);
    expect(mockUpdateBackup).not.toHaveBeenCalled();
    expect(nativeCompletion).toBeDefined();
    finishWrite?.(writeResult);
    await nativeCompletion;
    expect(mockUpdateBackup).toHaveBeenCalledTimes(shouldPersist ? 1 : 0);
    if (shouldPersist) {
      expect(mockUpdateBackup).toHaveBeenCalledWith({
        walletId: 'wallet',
        isBackedUp: true,
      });
    }
    expect(mockDecision).toHaveBeenCalledTimes(1);
    expect(mockSuccess).not.toHaveBeenCalled();
    expect(mockEmit).not.toHaveBeenCalled();
  },
);

it('does not import or report success until validation completes', async () => {
  mockImport.mockResolvedValue({ ...success(), data: 'encoded-fixture' });
  mockValidate.mockRejectedValue(new Error('invalid mnemonic'));
  const { result } = renderHook(() => useLiteCard());
  await result.current.importWallet();
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('accepts the iOS V1 unknown backup flag on a fresh card without losing the native identity guard', async () => {
  mockRead.mockResolvedValue(
    success({ ...freshCard, cardVersion: 1, hasBackup: null }),
  );
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(true);
  expect(mockWrite).toHaveBeenCalledWith(
    'encoded-fixture',
    '000000',
    false,
    'fixture-card',
  );
  expect(mockOverwrite).not.toHaveBeenCalled();
});

it.each([
  { ...backedUpCard },
  { ...freshCard, hasBackup: true },
  { ...initializedCard, hasBackup: null },
  { ...freshCard, hasBackup: null },
  { ...initializedCard, cardVersion: undefined },
  { ...initializedCard, cardVersion: undefined, hasBackup: null },
  { ...initializedCard, cardVersion: 3 },
])('prevents unsafe V2 or unknown writes on %j', async (card) => {
  mockRead.mockResolvedValue(success(card));
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockOverwrite).not.toHaveBeenCalled();
  expect(mockPIN).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
  expect(mockUpdateBackup).not.toHaveBeenCalled();
  expect(mockSuccess).not.toHaveBeenCalled();
});

it('routes an occupied card to management without resetting it', async () => {
  mockRead.mockResolvedValue(success(backedUpCard));
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockBackupChoice).toHaveBeenCalledWith('manage');
  expect(mockPushModal).toHaveBeenCalledTimes(1);
  expect(mockWrite).not.toHaveBeenCalled();
});

it('stays on the management screen when backup was started there', async () => {
  mockRead.mockResolvedValue(success(backedUpCard));
  const { result } = renderHook(() => useLiteCard({ isLiteCardHome: true }));
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockBackupChoice).toHaveBeenCalledWith('manage');
  expect(mockPushModal).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
});

it('allows a legacy fresh Android card only in non-overwrite mode', async () => {
  mockRead.mockResolvedValue(success({ ...freshCard, cardVersion: undefined }));
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(true);
  expect(mockWrite).toHaveBeenCalledWith(
    'encoded-fixture',
    '000000',
    false,
    'fixture-card',
  );
  expect(mockOverwrite).not.toHaveBeenCalled();
  expect(mockBackupChoice).not.toHaveBeenCalled();
});

it('asks for a native upgrade on legacy iOS without a backup flag', async () => {
  mockRead.mockResolvedValue(
    success({ ...freshCard, cardVersion: undefined, hasBackup: null }),
  );
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockBackupChoice).toHaveBeenCalledWith('update');
  expect(mockWrite).not.toHaveBeenCalled();
});

it('stops when a retry finds that the first write actually committed', async () => {
  mockRead
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(success(backedUpCard));
  mockWrite.mockResolvedValueOnce({
    cardInfo: null,
    data: null,
    error: { code: 2001 },
  });
  mockBackupChoice.mockResolvedValue(false);
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockRead).toHaveBeenCalledTimes(2);
  expect(mockWrite).toHaveBeenCalledTimes(1);
  expect(mockUpdateBackup).not.toHaveBeenCalled();
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('cancels continuation before requesting a PIN', async () => {
  mockRead.mockResolvedValue(success(initializedCard));
  mockBackupChoice.mockResolvedValue(false);
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockPIN).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
});

it('keeps explicit confirmed V1 overwrite with the original identity guard', async () => {
  mockRead.mockResolvedValue(
    success({ ...backedUpCard, cardVersion: 1, hasBackup: null }),
  );
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(true);
  expect(mockOverwrite).toHaveBeenCalledTimes(1);
  expect(mockWrite).toHaveBeenCalledWith(
    'encoded-fixture',
    '000000',
    true,
    'fixture-card',
  );
});

it('does not open the second PIN prompt when confirmation also unmounts the flow', async () => {
  const { result, unmount } = renderHook(() => useLiteCard());
  mockPIN.mockImplementationOnce(async () => {
    unmount();
    return '000000';
  });
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockPIN).toHaveBeenCalledTimes(1);
  expect(mockWrite).not.toHaveBeenCalled();
  expect(mockBackupResult.mock.calls).toEqual([[{ isSuccess: false }]]);
});

it.each(['importWallet', 'changePIN'] as const)(
  'does not reuse the PIN after a terminal card error during %s',
  async (operation) => {
    mockDecision.mockResolvedValueOnce('cancel');
    mockImport.mockResolvedValueOnce({
      error: { code: 3005 },
      data: null,
      cardInfo: null,
    });
    const { result } = renderHook(() => useLiteCard());
    await result.current[operation]();
    expect(mockImport).toHaveBeenCalledTimes(1);
    expect(mockPIN).toHaveBeenCalledTimes(1);
    expect(mockValidate).not.toHaveBeenCalled();
    expect(mockChangePin).not.toHaveBeenCalled();
  },
);

it('stops a locked V2 continuation before another read or write', async () => {
  mockRead.mockResolvedValue(success(initializedCard));
  mockWrite.mockResolvedValueOnce({
    error: { code: 3005 },
    data: null,
    cardInfo: { ...initializedCard, pinRetryCount: 0 },
  });
  mockDecision
    .mockResolvedValueOnce('continue')
    .mockResolvedValueOnce('cancel');
  const { result } = renderHook(() => useLiteCard());
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockRead).toHaveBeenCalledTimes(1);
  expect(mockWrite).toHaveBeenCalledTimes(1);
  expect(mockUpdateBackup).not.toHaveBeenCalled();
});

it('retries an import PIN without reporting intermediate failure or importing the failed payload', async () => {
  mockDecision
    .mockResolvedValueOnce('retryPin')
    .mockResolvedValueOnce('continue');
  mockImport
    .mockResolvedValueOnce({ ...success(), error: { code: 3001 }, data: '' })
    .mockResolvedValueOnce({ ...success(), data: 'encoded-fixture' });
  const { result } = renderHook(() => useLiteCard());
  await result.current.importWallet();
  expect(mockImport).toHaveBeenCalledTimes(2);
  expect(mockPIN).toHaveBeenCalledTimes(2);
  expect(mockValidate).toHaveBeenCalledTimes(1);
  expect(mockPushModal).toHaveBeenCalledTimes(1);
});

it('does not read the mnemonic or open a PIN prompt if permission resolves while unmounting', async () => {
  const { result, unmount } = renderHook(() => useLiteCard());
  mockNFC.checkNFCEnabledPermission.mockImplementationOnce(async () => {
    unmount();
  });
  await expect(result.current.backupWallet()).resolves.toBe(false);
  expect(mockReadMnemonic).not.toHaveBeenCalled();
  expect(mockPIN).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
  expect(mockBackupResult.mock.calls).toEqual([[{ isSuccess: false }]]);
});
