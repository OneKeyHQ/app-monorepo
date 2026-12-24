import {
  DeviceNotSame,
  OneKeyLocalError,
  PasswordPromptDialogCancel,
  UserCancelFromOutside,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EXT_UI_TO_BG_PORT_NAME } from '@onekeyhq/shared/types';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import {
  perpsDepositOrderAtom,
  perpsDepositSendingAtom,
} from '../states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '../states/jotai/jotaiStorage';

import ServiceSwap from './ServiceSwap';

import type { IPerpsDepositInfo } from '../vaults/types';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: {
      formatMessage: ({ id }: { id: string }, values?: object) =>
        values ? `${id} ${Object.values(values).join(' ')}` : id,
    },
    getLocale: () => 'en-US',
    onLocaleChange: () => undefined,
  },
}));

const ACCOUNT_1 = '0xAaAa000000000000000000000000000000000001';
const ACCOUNT_2 = '0xBbBb000000000000000000000000000000000002';

const orderFields = {
  amount: '1500',
  orderId: 'order-1',
  isArbUSDCOrder: false,
  accountId: "hd-1--m/44'/60'/0'/0/0",
  indexedAccountId: 'hd-1--0',
  perpsAccountId: "hd-1--m/44'/60'/0'/0/0",
  token: {
    networkId: 'evm--1',
    contractAddress: '',
    name: 'Ethereum',
    symbol: 'ETH',
    decimals: 18,
    networkLogoURI: '',
    isNative: true,
  },
};
const deposit: IPerpsDepositInfo = {
  ...orderFields,
  receiverAddress: ACCOUNT_1,
  fromAmount: '0.50',
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function makeService(ports: Record<string, { name: string }> = {}) {
  const showToast = jest.fn();
  const service = new ServiceSwap({
    backgroundApi: { serviceApp: { showToast }, bridgeExtBg: { ports } },
  });
  const followOrders = jest
    .spyOn(service, 'perpDepositOrderFetchLoop')
    .mockResolvedValue(undefined);
  return { service, showToast, followOrders };
}

// Starts to send a deposit and returns what ends the sending.
async function startSending(
  service: ServiceSwap,
  options: { deposit?: IPerpsDepositInfo; pageSignal?: AbortSignal } = {},
) {
  const sending = createDeferred<{ txid: string }>();
  const started = createDeferred<void>();
  const result = service.withPerpDeposit({
    deposit,
    ...options,
    submit: () => {
      started.resolve();
      return sending.promise;
    },
  });
  await started.promise;
  return { ...sending, result };
}

const sendingAddresses = async () =>
  (await perpsDepositSendingAtom.get()).map((item) => item.receiverAddress);
const orders = async () => (await perpsDepositOrderAtom.get()).orders;

describe('ServiceSwap.withPerpDeposit', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
    globalJotaiStorageReadyHandler.resolveReady(true);
  });

  beforeEach(async () => {
    await perpsDepositOrderAtom.set({ orders: [] });
    await perpsDepositSendingAtom.set([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  it('notes the Perps account until the deposit is sent, and adds its order', async () => {
    const { service, followOrders } = makeService();
    const sending = await startSending(service);

    expect(await perpsDepositSendingAtom.get()).toEqual([
      {
        id: expect.any(String),
        receiverAddress: ACCOUNT_1.toLowerCase(),
        startedAt: expect.any(Number),
      },
    ]);
    expect(await orders()).toEqual([]);

    sending.resolve({ txid: '0x1' });
    await expect(sending.result).resolves.toEqual({ txid: '0x1' });

    expect(await sendingAddresses()).toEqual([]);
    expect(await orders()).toEqual([
      {
        ...orderFields,
        fromTxId: '0x1',
        status: ESwapTxHistoryStatus.PENDING,
        time: expect.any(Number),
      },
    ]);
    expect(followOrders).toHaveBeenCalledTimes(1);
    expect(followOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: orderFields.accountId,
        indexedAccountId: orderFields.indexedAccountId,
      }),
    );
  });

  it.each([
    ['a rejection in the app', new PasswordPromptDialogCancel()],
    ['a rejection on the device', new UserCancelFromOutside()],
    ['the wrong device', new DeviceNotSame()],
    ['a timeout', new OneKeyLocalError('timeout of 10000ms exceeded')],
  ])('leaves nothing behind after %s', async (_name, error) => {
    const { service, showToast, followOrders } = makeService();
    const sending = await startSending(service);
    expect(await sendingAddresses()).toEqual([ACCOUNT_1.toLowerCase()]);

    sending.reject(error);
    await expect(sending.result).rejects.toBe(error);

    expect(await sendingAddresses()).toEqual([]);
    expect(await orders()).toEqual([]);
    expect(showToast).not.toHaveBeenCalled();
    expect(followOrders).not.toHaveBeenCalled();
  });

  it('ends only its own note', async () => {
    const { service } = makeService();
    const first = await startSending(service);
    const second = await startSending(service, {
      deposit: { ...deposit, receiverAddress: ACCOUNT_2 },
    });

    first.resolve({ txid: '0x1' });
    await first.result;
    expect(await sendingAddresses()).toEqual([ACCOUNT_2.toLowerCase()]);

    second.resolve({ txid: '0x2' });
    await second.result;
    expect(await sendingAddresses()).toEqual([]);
    expect((await orders()).map((item) => item.fromTxId)).toEqual([
      '0x1',
      '0x2',
    ]);
  });

  it('says that a deposit without a confirm page was sent', async () => {
    const { service, showToast } = makeService();
    const sending = await startSending(service);
    expect(showToast).not.toHaveBeenCalled();
    sending.resolve({ txid: '0x1' });
    await sending.result;
    expect(showToast.mock.calls).toEqual([
      [
        {
          method: 'success',
          title: ETranslations.feedback_transaction_submitted,
          message: `${ETranslations.perp_toast_deposit_success_eta_one_minute__msg} 0.5 ETH`,
          toastId: '0x1',
        },
      ],
    ]);
  });

  it('leaves the message to the confirm page while that is open', async () => {
    const { service, showToast } = makeService();
    const page = new AbortController();
    const sending = await startSending(service, { pageSignal: page.signal });
    sending.resolve({ txid: '0x1' });
    await sending.result;
    expect(showToast).not.toHaveBeenCalled();
    expect(await orders()).toHaveLength(1);
  });

  it.each(['while the deposit was sent', 'before it could say so'])(
    'says it in place of a confirm page that was left %s',
    async (moment) => {
      const { service, showToast } = makeService();
      const page = new AbortController();
      const sending = await startSending(service, { pageSignal: page.signal });
      if (moment === 'while the deposit was sent') page.abort();
      sending.resolve({ txid: '0x1' });
      await sending.result;
      page.abort();
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(await orders()).toHaveLength(1);
    },
  );

  it('says it in place of a confirm page that was closed with its extension window', async () => {
    const ports: Record<string, { name: string }> = {
      window: { name: EXT_UI_TO_BG_PORT_NAME },
      site: { name: 'a site' },
    };
    const { service, showToast } = makeService(ports);
    const { signal: pageSignal } = new AbortController();

    const first = await startSending(service, { pageSignal });
    delete ports.site;
    first.resolve({ txid: '0x1' });
    await first.result;
    expect(showToast).not.toHaveBeenCalled();

    const second = await startSending(service, { pageSignal });
    delete ports.window;
    second.resolve({ txid: '0x2' });
    await second.result;
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ toastId: '0x2' }),
    );
  });

  it('adds one order and one message for one transaction', async () => {
    const { service, showToast } = makeService();
    const sending = await startSending(service);
    sending.resolve({ txid: '0x1' });
    await sending.result;
    await service.followPerpDeposit({ deposit, txId: '0x1' });
    expect(await orders()).toHaveLength(1);
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it('sends a deposit whose note and order cannot be written, and says so', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest
      .spyOn(perpsDepositSendingAtom, 'set')
      .mockRejectedValue(new OneKeyLocalError('write failed'));
    jest
      .spyOn(perpsDepositOrderAtom, 'set')
      .mockRejectedValue(new OneKeyLocalError('write failed'));
    const { service, showToast } = makeService();
    const sending = await startSending(service);
    sending.resolve({ txid: '0x1' });
    await expect(sending.result).resolves.toEqual({ txid: '0x1' });
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});
