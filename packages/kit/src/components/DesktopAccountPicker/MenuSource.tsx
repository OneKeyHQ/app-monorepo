// What is in an account's and a wallet's menu, when, and what each does is the app's own. It comes as rows for the app's
// menu, so they are mounted out of sight, read, and pressed from the picker's (Menus.tsx).
import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import type { IDialogInstance } from '@onekeyhq/components';
import { Dialog, Toast } from '@onekeyhq/components';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { getVendorProfile } from '@onekeyhq/shared/src/hardware/config/vendorProfile';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EModalRoutes,
  EOnboardingV2OneKeyIDLoginMode,
} from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { shouldShowMnemonicBackupEntryForWallet } from '../../utils/botWalletStatusUtils';
import { AccountCopyButton } from '../../views/AccountManagerStacks/components/AccountEdit/AccountCopyButton';
import { AccountExportPrivateKeyButton } from '../../views/AccountManagerStacks/components/AccountEdit/AccountExportPrivateKeyButton';
import { AccountMoveToTopButton } from '../../views/AccountManagerStacks/components/AccountEdit/AccountMoveToTopButton';
import { AccountRemoveButton } from '../../views/AccountManagerStacks/components/AccountEdit/AccountRemoveButton';
import { AccountRenameButton } from '../../views/AccountManagerStacks/components/AccountEdit/AccountRenameButton';
import { showWalletAvatarEditDialog } from '../../views/AccountManagerStacks/components/WalletAvatarEdit';
import { AddHiddenWalletButton } from '../../views/AccountManagerStacks/components/WalletEdit/AddHiddenWalletButton';
import { BatchCreateAccountButton } from '../../views/AccountManagerStacks/components/WalletEdit/BatchCreateAccountButton';
import { BulkCopyAddressesButton } from '../../views/AccountManagerStacks/components/WalletEdit/BulkCopyAddressesButton';
import { DeviceManagementButton } from '../../views/AccountManagerStacks/components/WalletEdit/DeviceManagementButton';
import {
  shouldShowAddHiddenWalletButtonForWallet,
  shouldShowDeviceManagementButtonForWallet,
} from '../../views/AccountManagerStacks/components/WalletEdit/WalletEditButtonUtils';
import { WalletRemoveButton } from '../../views/AccountManagerStacks/components/WalletEdit/WalletRemoveButton';
import { WalletRenameButton } from '../../views/AccountManagerStacks/components/WalletRename';
import { useAccountEditActionListOptionsV2 } from '../../views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountEditActionListV2';
import { usePrimeAvailable } from '../../views/Prime/hooks/usePrimeAvailable';
import { useWalletBoundReferralCode } from '../../views/ReferFriends/hooks/useWalletBoundReferralCode';
import { InviteCodeDialog } from '../../views/ReferFriends/hooks/useWalletBoundReferralCode/InviteCodeDialog';
import { useKeylessWallet } from '../KeylessWallet/useKeylessWallet';
import { useOneKeyAuth } from '../OneKeyAuth/useOneKeyAuth';
import { useWalletBackupActionList } from '../WalletBackup';

import { inWalletOrder } from './menuItems';
import { forgetReferrals, takesReferral } from './referral';
import { useAddStandard } from './useAddStandard';
import { canAddStandard, isHiddenWallet } from './walletKind';
import { useWords } from './words';

import type { IEntry, IItemId } from './menuItems';
import type { IGroup, IPerson } from './types';

const noop = () => undefined;

// Around a row of the app's: which it is, and its name where the row says something else or more.
function Item({
  id,
  label,
  badge,
  children,
}: {
  id: IItemId;
  label?: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <div data-item={id} data-label={label} data-badge={badge}>
      {children}
    </div>
  );
}

const readItem = (host: HTMLElement): IEntry[] => {
  const button = host.querySelector<HTMLElement>('button, [role="button"]');
  const { item, label = button?.textContent, badge } = host.dataset;
  if (!button || !label) return [];
  return [
    {
      id: item as IItemId,
      label,
      badge,
      disabled:
        (button as HTMLButtonElement).disabled ||
        button.getAttribute('aria-disabled') === 'true',
      run: () => button.click(),
    },
  ];
};

// Reads the rows once they are there, and again if one comes later.
function Source({
  children,
  onRead,
}: {
  children: ReactNode;
  onRead: (entries: IEntry[]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return undefined;
    let last = '';
    const read = () => {
      const entries = [
        ...host.querySelectorAll<HTMLElement>('[data-item]'),
      ].flatMap(readItem);
      const now = JSON.stringify(entries);
      if (now === last) return;
      last = now;
      if (entries.length) onRead(entries);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [onRead]);
  return (
    <div ref={ref} className="ws-pick-source" aria-hidden>
      {children}
    </div>
  );
}

type ISourceProps = {
  networkId?: string;
  onRead: (entries: IEntry[]) => void;
};

// The app gives an account's rows as one piece; what each of them is, is told by what draws it.
const EXPORTS = {
  privateKey: 'privateKey',
  publicKey: 'publicKey',
  mnemonic: 'phrase',
} as const;
const personItemOf = ({ type, props }: ReactElement): IItemId => {
  if (type === AccountExportPrivateKeyButton) {
    const { exportType } = props as { exportType: keyof typeof EXPORTS };
    return EXPORTS[exportType];
  }
  if (type === AccountCopyButton) return 'copy';
  if (type === AccountRenameButton) return 'rename';
  if (type === AccountMoveToTopButton) return 'top';
  return type === AccountRemoveButton ? 'remove' : 'other';
};
type IHolder = ReactElement<{ children?: ReactNode }>;
const marked = (node: ReactNode): ReactNode =>
  Children.map(node, (child) => {
    if (!isValidElement(child)) return null;
    if (child.type === Fragment)
      return marked((child as IHolder).props.children);
    return <Item id={personItemOf(child)}>{child}</Item>;
  });

export function PersonSource({
  group,
  person,
  networkId,
  allNetworks,
  onRead,
}: ISourceProps & {
  group: IGroup;
  person: IPerson;
  allNetworks: boolean;
}) {
  const { section, wallet, people, others } = group;
  const first = section?.firstAccount;
  const { ready, renderItemsAsync } = useAccountEditActionListOptionsV2({
    avatarNetworkId: person.avatarNetworkId,
    accountsCount: people.length,
    indexedAccount: person.indexedAccount,
    firstIndexedAccount: others
      ? undefined
      : (first as IPerson['indexedAccount']),
    account: person.account,
    firstAccount: others ? (first as IPerson['account']) : undefined,
    wallet,
    networkId,
  });
  const [items, setItems] = useState<ReactNode>(null);
  const render = useRef(renderItemsAsync);
  render.current = renderItemsAsync;
  useEffect(() => {
    if (!ready) return undefined;
    let live = true;
    void render
      .current({ handleActionListClose: noop, handleActionListOpen: noop })
      .then((node) => {
        // Its outermost only gives the rows the account selector they belong to.
        if (!live || !isValidElement(node)) return;
        const holder = node as IHolder;
        setItems(cloneElement(holder, {}, marked(holder.props.children)));
      });
    return () => {
      live = false;
    };
  }, [ready]);
  const read = useCallback(
    (entries: IEntry[]) =>
      onRead(
        entries.map((entry) => ({
          ...entry,
          // On all networks the app asks which address is meant.
          stays: entry.id === 'top' || (entry.id === 'copy' && !allNetworks),
        })),
      ),
    [allNetworks, onRead],
  );
  return <Source onRead={read}>{items}</Source>;
}

// For a wallet signed in with Google or Apple.
function useResetPin() {
  const intl = useIntl();
  const { goToOneKeyIDLoginPageForKeylessWallet } = useKeylessWallet();
  return async () => {
    let working: IDialogInstance | undefined;
    try {
      await backgroundApiProxy.servicePassword.promptPasswordVerify({
        reason: EReasonForNeedPassword.Security,
      });
      working = Dialog.loading({
        title: intl.formatMessage({ id: ETranslations.global_preparing }),
      });
      const isUp =
        await backgroundApiProxy.serviceKeylessWallet.apiCheckAuthServerStatus();
      if (!isUp) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.auth_server_error_text,
          }),
        });
        return;
      }
      await goToOneKeyIDLoginPageForKeylessWallet({
        mode: EOnboardingV2OneKeyIDLoginMode.KeylessResetPin,
      });
    } finally {
      void working?.close();
    }
  };
}

const BACKUP_GLYPHS: Record<string, IGlyph> = {
  SignatureOutline: 'file',
  OnekeyLiteOutline: 'key',
  OnekeyKeytagOutline: 'key',
};

// The items of a wallet's own menu that the app does not give as rows.
function useOwnItems({ wallet }: Pick<IGroup, 'wallet'>): IEntry[] {
  const intl = useIntl();
  const t = (id: ETranslations) => intl.formatMessage({ id });
  const words = useWords();
  const navigation = useAppNavigation();
  const resetPin = useResetPin();
  const { items: ways } = useWalletBackupActionList({ wallet });
  const { confirmBindReferralCode } = useWalletBoundReferralCode();
  const walletId = wallet.id;
  // As it was when the menu opened.
  const [refers] = useState(() => takesReferral(walletId));
  const entries: Array<IEntry | false | undefined> = [
    accountUtils.isHdWallet({ walletId }) && {
      id: 'avatar',
      label: t(ETranslations.global_edit_avatar),
      run: () => showWalletAvatarEditDialog({ wallet }),
    },
    shouldShowMnemonicBackupEntryForWallet({
      walletId,
      isKeylessWallet: wallet.isKeyless,
    }) && {
      id: 'backup',
      label: words.backUp,
      sub: (ways ?? []).flatMap((way): IEntry[] =>
        way
          ? [
              {
                id: 'backup',
                label: String(way.label),
                glyph: BACKUP_GLYPHS[String(way.icon)] ?? 'cloud',
                run: () => void way.onPress?.(noop),
              },
            ]
          : [],
      ),
    },
    wallet.isKeyless && {
      id: 'resetPin',
      label: t(ETranslations.reset_pin),
      run: () => void resetPin(),
    },
    wallet.isKeyless && {
      id: 'cloud',
      label: t(ETranslations.global_onekey_cloud),
      run: () =>
        navigation.pushModal(EModalRoutes.PrimeModal, {
          screen: EPrimePages.PrimeCloudSync,
        }),
    },
    refers && {
      id: 'referral',
      label: t(ETranslations.referral_enter_code__action),
      // The app's own opens in the page it was asked from, and this is in none.
      run: () => {
        Dialog.show({
          showExitButton: true,
          title: t(ETranslations.referral_apply_referral_code),
          renderContent: (
            <InviteCodeDialog
              wallet={wallet}
              onSuccess={forgetReferrals}
              confirmBindReferralCode={confirmBindReferralCode}
            />
          ),
        });
      },
    },
    isHiddenWallet({ wallet }) && {
      id: 'hide',
      // Ticked is what will happen. Nothing is deleted: it is back once its passphrase is entered.
      label: words.hideAfterQuitting,
      checked: Boolean(wallet.isTemp),
      onTick: (isTemp) =>
        backgroundApiProxy.serviceAccount.setWalletTempStatus({
          walletId,
          isTemp,
        }),
    },
  ];
  return entries.filter((entry): entry is IEntry => Boolean(entry));
}

type IWalletSourceProps = ISourceProps & Pick<IGroup, 'wallet' | 'device'>;

// The wallet itself: a device and its standard wallet are one record, and have one menu.
export function WalletSource({ wallet, device, onRead }: IWalletSourceProps) {
  const intl = useIntl();
  const addStandard = useAddStandard();
  const words = useWords();
  const own = useOwnItems({ wallet });
  const latest = useRef(own);
  latest.current = own;
  const read = useCallback(
    (entries: IEntry[]) =>
      onRead(inWalletOrder([...entries, ...latest.current])),
    [onRead],
  );
  const vendor = wallet.associatedDeviceInfo?.vendor;
  const isHidden = isHiddenWallet({ wallet });
  const isHwOrQrWallet = accountUtils.isHwOrQrWallet({ walletId: wallet.id });
  const kind = {
    isKeyless: wallet.isKeyless,
    isHiddenWallet: isHidden,
    isHwOrQrWallet,
    vendor,
  };
  // Another maker's standard wallet goes with the device.
  const isTheirs = getVendorProfile(vendor).isThirdParty;
  return (
    <Source onRead={read}>
      <Item
        id="rename"
        label={intl.formatMessage({ id: ETranslations.global_rename })}
      >
        <WalletRenameButton wallet={wallet} editable showBackupBadge={false} />
      </Item>
      {shouldShowDeviceManagementButtonForWallet(kind) ? (
        <Item id="device">
          <DeviceManagementButton wallet={wallet} onClose={noop} />
        </Item>
      ) : null}
      {canAddStandard({ wallet }) ? (
        <Item id="addStandard">
          <button type="button" onClick={() => addStandard({ wallet, device })}>
            {words.addStandard}
          </button>
        </Item>
      ) : null}
      {shouldShowAddHiddenWalletButtonForWallet(kind) ? (
        <Item id="addHidden">
          <AddHiddenWalletButton wallet={wallet} onClose={noop} />
        </Item>
      ) : null}
      {isHidden || (!wallet.isMocked && !isTheirs) ? (
        <Item id={isHwOrQrWallet && !isHidden ? 'removeStandard' : 'remove'}>
          <WalletRemoveButton isRemoveToMocked wallet={wallet} onClose={noop} />
        </Item>
      ) : null}
      {isHwOrQrWallet && !isHidden ? (
        <Item id="remove">
          <WalletRemoveButton wallet={wallet} onClose={noop} />
        </Item>
      ) : null}
    </Source>
  );
}

// What can be added to a device that has no standard wallet yet.
export function AddsSource({ wallet, device, onRead }: IWalletSourceProps) {
  const words = useWords();
  const addStandard = useAddStandard();
  return (
    <Source onRead={onRead}>
      <Item id="addStandard">
        <button type="button" onClick={() => addStandard({ wallet, device })}>
          {words.addStandard}
        </button>
      </Item>
      <Item id="addHidden">
        <AddHiddenWalletButton wallet={wallet} onClose={noop} />
      </Item>
    </Source>
  );
}

// What is done with all the accounts of a wallet.
export function AccountsSource({
  wallet,
  device,
  networkId,
  allNetworks,
  num,
  onRead,
}: IWalletSourceProps & { allNetworks: boolean; num: number }) {
  const intl = useIntl();
  const t = (id: ETranslations) => intl.formatMessage({ id });
  const { activeAccount } = useActiveAccount({ num });
  const { isPrimeAvailable } = usePrimeAvailable();
  const { isPrimeActive, isPrimeSubscriptionActive } = useOneKeyAuth();
  const isPrimeUser = Boolean(isPrimeSubscriptionActive);
  return (
    <Source onRead={onRead}>
      <Item id="manage" label={t(ETranslations.global_manage_accounts)}>
        <BatchCreateAccountButton
          focusedWalletInfo={{ wallet, device }}
          activeAccount={activeAccount}
          currentNetworkId={allNetworks ? undefined : networkId}
          onClose={noop}
        />
      </Item>
      {isPrimeAvailable && !wallet.deprecated && wallet.backuped ? (
        <Item
          id="copyAll"
          label={t(ETranslations.global_bulk_copy_addresses)}
          badge={isPrimeUser ? undefined : t(ETranslations.prime_status_prime)}
        >
          <BulkCopyAddressesButton
            wallet={wallet}
            networkId={networkId ?? ''}
            isPrimeActive={isPrimeActive}
            isPrimeUser={isPrimeUser}
            onClose={noop}
            entryPoint="accountSelectorAddMenu"
          />
        </Item>
      ) : null}
    </Source>
  );
}
