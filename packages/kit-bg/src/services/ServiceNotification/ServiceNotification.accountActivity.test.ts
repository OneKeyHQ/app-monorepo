import { cloneDeep } from 'lodash';

import type { INotificationPushSettings } from '@onekeyhq/shared/types/notification';

import { SimpleDbEntityNotificationSettings } from '../../dbs/simple/entity/SimpleDbEntityNotificationSettings';
import { notificationsAtom } from '../../states/jotai/atoms';

import ServiceNotification from './ServiceNotification';

import type { IDBAccount, IDBWallet } from '../../dbs/local/types';
import type {
  IAccountActivityNotificationSettings,
  ISimpleDbNotificationSettings,
} from '../../dbs/simple/entity/SimpleDbEntityNotificationSettings';
import type { INotificationsPersistAtomData } from '../../states/jotai/atoms/notifications';

jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({
  __esModule: true,
  default: {},
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT: 20,
}));

jest.mock('../../states/jotai/atoms', () => ({
  notificationsAtom: {
    get: jest.fn(async () => ({ maxAccountCount: 50 })),
    set: jest.fn(),
  },
  primePersistAtom: {
    get: jest.fn(async () => ({ primeSubscription: { isActive: true } })),
  },
}));

function buildWallet(
  id: string,
  accountIds: string[],
  overrides: Partial<IDBWallet> = {},
): IDBWallet {
  return {
    id,
    name: id,
    type: 'hd',
    backuped: true,
    accounts: [],
    nextIds: {},
    walletNo: 1,
    dbIndexedAccounts: accountIds.map((accountId, index) => ({
      id: accountId,
      name: accountId,
      walletId: id,
      index,
      idHash: accountId,
    })),
    ...overrides,
  };
}

function buildAccount(id: string): IDBAccount {
  return {
    id,
    name: id,
    type: undefined,
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address: '',
  };
}

function buildSettings(
  enabledIds: string[],
  disabledIds: string[] = [],
): IAccountActivityNotificationSettings[string] {
  const accounts: IAccountActivityNotificationSettings[string]['accounts'] = {};
  for (const id of enabledIds) {
    accounts[id] = { enabled: true };
  }
  for (const id of disabledIds) {
    accounts[id] = { enabled: false };
  }
  return {
    enabled: true,
    accounts,
  };
}

describe('ServiceNotification account activity after account removal', () => {
  let service: ServiceNotification;
  const previousIsInBackground = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
    service = new ServiceNotification({ backgroundApi: {} });
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousIsInBackground;
  });

  function rebuild(
    notificationWallets: IDBWallet[],
    settings: IAccountActivityNotificationSettings,
    maxAccountCount = 20,
  ) {
    return service.rebuildAccountActivity({
      notificationWallets,
      currentAccountActivity: settings,
      settings: { accountActivity: settings },
      maxAccountCount,
    });
  }

  it.each(['indexed', 'imported'])(
    'removes deleted %s accounts from settings and the notification count',
    async (kind) => {
      const wallet = buildWallet('wallet', ['kept']);
      if (kind === 'imported') {
        wallet.dbIndexedAccounts = undefined;
        wallet.dbAccounts = [buildAccount('kept')];
      }
      const input = { wallet: buildSettings(['kept', 'removed']) };
      const snapshot = cloneDeep(input);
      const result = rebuild([wallet], input);

      expect(result).toEqual({ wallet: buildSettings(['kept']) });
      expect(input).toEqual(snapshot);
      const entity = new SimpleDbEntityNotificationSettings();
      jest
        .spyOn(entity, 'getRawData')
        .mockResolvedValue({ accountActivity: result });
      await expect(entity.getEnabledAccountCount()).resolves.toBe(1);
    },
  );

  it('releases deleted account quota while keeping existing enabled accounts', () => {
    const result = rebuild(
      [buildWallet('wallet', ['new-first', 'new-second', 'kept'])],
      { wallet: buildSettings(['kept', 'removed']) },
      2,
    );

    expect(result).toEqual({
      wallet: buildSettings(['new-first', 'kept'], ['new-second']),
    });
  });

  it('keeps explicit disabled account and wallet preferences', () => {
    const result = rebuild(
      [
        buildWallet('wallet', ['kept', 'disabled']),
        buildWallet('disabled-wallet', ['account']),
      ],
      {
        wallet: buildSettings(['kept', 'removed'], ['disabled']),
        'disabled-wallet': {
          ...buildSettings(['account']),
          enabled: false,
        },
      },
    );

    expect(result).toEqual({
      wallet: buildSettings(['kept'], ['disabled']),
      'disabled-wallet': {
        ...buildSettings(['account']),
        enabled: false,
      },
    });
  });

  it('preserves disabled wallet selections across rebuilds without reserving quota', () => {
    const wallets = [
      buildWallet('disabled-wallet', ['selected', 'unselected', 'new']),
      buildWallet('active-wallet', ['active']),
    ];
    const settings = {
      'disabled-wallet': {
        ...buildSettings(['selected', 'removed'], ['unselected']),
        enabled: false,
      },
      'active-wallet': buildSettings(['active']),
    };
    const result = rebuild(wallets, settings, 1);
    expect(result).toEqual({
      'disabled-wallet': {
        ...buildSettings(['selected'], ['unselected', 'new']),
        enabled: false,
      },
      'active-wallet': buildSettings(['active']),
    });
    expect(rebuild(wallets, result, 1)).toEqual(result);
    result['disabled-wallet'].enabled = true;
    expect(rebuild(wallets, result, 2)['disabled-wallet']).toEqual(
      buildSettings(['selected'], ['unselected', 'new']),
    );
    expect(settings['disabled-wallet'].accounts.removed.enabled).toBe(true);
  });

  it('cleans hidden wallet accounts and removed wallets from the same quota', () => {
    const result = rebuild(
      [
        buildWallet('wallet', ['new'], {
          hiddenWallets: [buildWallet('hidden', ['kept'])],
        }),
      ],
      {
        wallet: buildSettings(['removed']),
        hidden: buildSettings(['kept', 'hidden-removed']),
        'removed-wallet': buildSettings(['account']),
      },
      2,
    );

    expect(result).toEqual({
      wallet: buildSettings(['new']),
      hidden: buildSettings(['kept']),
    });
  });

  it('clears the last account and keeps an empty wallet disabled', () => {
    const result = rebuild([buildWallet('wallet', [])], {
      wallet: buildSettings(['removed']),
    });

    expect(result).toEqual({ wallet: { enabled: false, accounts: {} } });
    expect(rebuild([], result)).toEqual({});
  });

  it('reserves full quota for existing accounts even when new ones come first', () => {
    expect(
      rebuild(
        [buildWallet('wallet', ['new', 'first', 'second'])],
        { wallet: buildSettings(['first', 'second']) },
        2,
      ),
    ).toEqual({ wallet: buildSettings(['first', 'second'], ['new']) });
  });

  it('enables only the allowed account count on first initialization', () => {
    expect(
      service.rebuildAccountActivity({
        notificationWallets: [buildWallet('wallet', ['first', 'second'])],
        currentAccountActivity: {},
        settings: undefined,
        maxAccountCount: 1,
      }),
    ).toEqual({ wallet: buildSettings(['first'], ['second']) });
  });

  it('rebuilds live accounts when stored wallet settings omit accounts', async () => {
    // Older wallet toggles can persist this shape despite the required type.
    const settings = {
      accountActivity: { wallet: { enabled: true } },
    } as unknown as ISimpleDbNotificationSettings;
    const snapshot = cloneDeep(settings);
    const legacyService = new ServiceNotification({
      backgroundApi: {
        simpleDb: {
          notificationSettings: {
            getRawData: jest.fn(async () => settings),
          },
        },
      },
    });
    const save = jest
      .spyOn(legacyService, 'saveAccountActivityNotificationSettings')
      .mockResolvedValue(undefined);

    await legacyService.fixAccountActivityNotificationSettings({
      notificationWallets: [buildWallet('wallet', ['live-account'])],
    });

    expect(save).toHaveBeenCalledWith({
      wallet: buildSettings(['live-account']),
    });
    expect(settings).toEqual(snapshot);
  });

  const lastAtomUpdate = () => {
    const { calls } = jest.mocked(notificationsAtom.set).mock;
    return calls[calls.length - 1][0] as (
      value: INotificationsPersistAtomData,
    ) => INotificationsPersistAtomData;
  };
  const dismissAt = (maxAccountCount: number) =>
    ServiceNotification.prototype.dismissAccountLimitAlert.call(
      {} as ServiceNotification,
      { maxAccountCount },
    );
  const saveLimit = (maxAccount: number) =>
    ServiceNotification.prototype.saveMaxAccountCount.call(
      {
        backgroundApi: {
          simpleDb: {
            notificationSettings: {
              backupPrimeAccountActivityNotificationSettings: jest.fn(),
            },
          },
        },
      } as unknown as ServiceNotification,
      { serverSettings: { maxAccount } as INotificationPushSettings },
    );

  it('records a close of the account-limit notice for the limit in force', async () => {
    await dismissAt(50);
    const next = lastAtomUpdate()({
      maxAccountCount: 50,
    } as INotificationsPersistAtomData);

    expect(next.accountLimitAlertDismissedFor).toBe(50);
  });

  it('drops a close from a notice naming a limit the background has replaced', async () => {
    // The notice the user closes still names 50, while the background has
    // already moved the limit to 100.
    await dismissAt(50);
    const current = { maxAccountCount: 100 } as INotificationsPersistAtomData;

    expect(lastAtomUpdate()(current)).toBe(current);
  });

  it('shows the account-limit notice again when the limit changes, even back to the closed one', async () => {
    let state = {
      maxAccountCount: 50,
      accountLimitAlertDismissedFor: 50,
    } as INotificationsPersistAtomData;

    await saveLimit(100);
    state = lastAtomUpdate()(state);
    expect(state.maxAccountCount).toBe(100);
    expect(state.accountLimitAlertDismissedFor).toBeUndefined();

    await saveLimit(50);
    state = lastAtomUpdate()(state);
    expect(state.maxAccountCount).toBe(50);
    expect(state.accountLimitAlertDismissedFor).toBeUndefined();
  });

  it('keeps the close while the limit stays the same', async () => {
    const state = {
      maxAccountCount: 50,
      accountLimitAlertDismissedFor: 50,
    } as INotificationsPersistAtomData;

    await saveLimit(50);

    expect(lastAtomUpdate()(state)).toBe(state);
  });

  it('filters deleted Prime backup accounts after restoring live preferences', async () => {
    const settings: ISimpleDbNotificationSettings = {
      accountActivity: { wallet: buildSettings([], ['kept', 'disabled']) },
      primeBackupAccountActivity: {
        wallet: buildSettings(['kept', 'removed'], ['disabled']),
        hidden: buildSettings(['hidden-kept', 'hidden-removed']),
        'removed-wallet': buildSettings(['account']),
      },
    };
    const snapshot = cloneDeep(settings);
    const primeService = new ServiceNotification({
      backgroundApi: {
        simpleDb: {
          notificationSettings: {
            getRawData: jest.fn(async () => settings),
          },
        },
      },
    });
    const save = jest
      .spyOn(primeService, 'saveAccountActivityNotificationSettings')
      .mockResolvedValue(undefined);

    await primeService.fixAccountActivityNotificationSettings({
      notificationWallets: [
        buildWallet('wallet', ['kept', 'disabled'], {
          hiddenWallets: [buildWallet('hidden', ['hidden-kept'])],
        }),
      ],
    });

    expect(save).toHaveBeenCalledWith({
      wallet: buildSettings(['kept'], ['disabled']),
      hidden: buildSettings(['hidden-kept']),
    });
    expect(settings).toEqual(snapshot);
  });
});
