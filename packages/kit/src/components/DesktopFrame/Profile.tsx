// The account at the bottom of the sidebar and its menu: shadcn's dropdown menu. What is in it, in which order, and what each item does are the app's own (ProfileDrawer/DesktopProfileMenu).
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { SizableText } from '@onekeyhq/components';
import { PopoverContext } from '@onekeyhq/components/src/actions/Popover/context';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { Keys, Tip } from '@onekeyhq/components/src/desktop/tip';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/dropdown-menu';
import { usePasswordPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IProfileDrawerItem } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/profileDrawer';
import {
  EModalRewardCenterRoutes,
  EModalRoutes,
  EModalSettingRoutes,
} from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import {
  isMacStyleKeyboard,
  shortcutsKeys,
} from '@onekeyhq/shared/src/shortcuts/shortcutsKeys.enum';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { useOnLock } from '../../hooks/useOnLock';
import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { useHomeTokenListSnapshot } from '../../states/jotai/contexts/tokenList/cells';
import { WalletXfpStatusReminder } from '../../views/Home/components/WalletXfpStatusReminder/WalletXfpStatusReminder';
import { showIntercom } from '../../views/Intercom/client';
import useScanQrCodeLazy from '../../views/ScanQrCode/hooks/useScanQrCodeLazy';
import {
  HomeFirmwareUpdateDetectHost,
  MoreActionProvider,
  useClosePopoverOnNavigate,
  useWalletMetaSilentRepair,
} from '../MoreActionButton';
import { useOneKeyAuth } from '../OneKeyAuth/useOneKeyAuth';
import { OneKeyIdAvatar } from '../OneKeyIdAvatar';
import { useProfileDrawerMarks } from '../ProfileDrawer/useProfileDrawerMarks';
import { useReviewControl } from '../ReviewControl';

import type {
  IProfileDrawerAppUpdate,
  IProfileDrawerMarks,
} from '../ProfileDrawer/profileDrawerMarks';

const LazyPrimeUserBadge = lazy(async () => {
  const { PrimeUserBadge } =
    await import('../../views/Prime/components/PrimeUserBadge');
  return { default: PrimeUserBadge };
});

const PRIME_MARK_TOOLTIP = { hovering: true, placement: 'top-start' } as const;
const COUNT_CAP = 99;
const UPDATE_LABEL_IDS: Record<IProfileDrawerAppUpdate, ETranslations> = {
  available: ETranslations.hardware_status_update_available,
  updating: ETranslations.global_updating,
  failed: ETranslations.global_update_failed,
};

// In the order a Mac menu writes them (⇧⌘L); elsewhere Ctrl comes first.
const { CmdOrCtrl, Shift } = shortcutsKeys;
const SETTINGS_KEYS = [CmdOrCtrl, ','];
const LOCK_KEYS = isMacStyleKeyboard
  ? [Shift, CmdOrCtrl, 'L']
  : [CmdOrCtrl, Shift, 'L'];

const isTravelModeActive = () =>
  travelModeManager.getRuntimeEnvironmentSync().profile.kind === 'travel-mode';

function ActionItem({
  glyph,
  label,
  item,
  trackId,
  testID,
  badge,
  keys,
  ignorePress,
  onPress,
}: {
  glyph: IGlyph;
  label: string;
  item: IProfileDrawerItem;
  trackId: string;
  testID: string;
  badge?: ReactNode;
  keys?: string[];
  // Looks and presses as usual but does nothing, as in travel mode.
  ignorePress?: boolean;
  onPress: () => void;
}) {
  return (
    <DropdownMenuItem
      data-testid={testID}
      closeOnClick={!ignorePress}
      onClick={() => {
        defaultLogger.ui.button.click({ trackId });
        if (ignorePress) return;
        defaultLogger.wallet.profileDrawer.profileDrawerItemClicked({
          item,
          hadMark: !!badge,
        });
        onPress();
      }}
    >
      <Glyph name={glyph} />
      {label}
      {badge}
      {keys ? <Keys keys={keys} className="tw:ml-auto" /> : null}
    </DropdownMenuItem>
  );
}

function IdentityItem() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { user, isLoggedIn, loginOneKeyId } = useOneKeyAuth();
  const isTravelMode = isTravelModeActive();

  useEffect(() => {
    // Travel mode rejects Prime calls.
    if (isLoggedIn && !isTravelMode) {
      void backgroundApiProxy.servicePrime.apiFetchPrimeUserInfo();
    }
  }, [isLoggedIn, isTravelMode]);

  const signIn = intl.formatMessage({
    id: ETranslations.sign_in_to_onekey_id__title,
  });
  const name = user?.nickname || 'OneKey ID';
  const isPrimeUser = user?.primeSubscription?.isActive && user?.onekeyUserId;
  const primeStatus = isPrimeUser
    ? intl.formatMessage({
        id: user?.isPrimeDeviceLimitExceeded
          ? ETranslations.prime_device_limit_reached
          : ETranslations.prime_status_prime,
      })
    : undefined;
  const ignorePress = !isLoggedIn && isTravelMode;
  return (
    // The user's row in shadcn's own sidebar menu (sidebar-07, nav-user): its gap and padding, with its 32 avatar.
    <DropdownMenuItem
      className="tw:gap-2 tw:py-1.5"
      data-testid="desktop-profile-menu-identity"
      aria-label={
        isLoggedIn
          ? [name, 'OneKey ID', primeStatus].filter(Boolean).join(', ')
          : signIn
      }
      closeOnClick={!ignorePress}
      onClick={() => {
        if (ignorePress) return;
        defaultLogger.ui.button.click({ trackId: 'wallet-onekey-id' });
        defaultLogger.wallet.profileDrawer.profileDrawerItemClicked({
          item: isLoggedIn ? 'oneKeyId' : 'signIn',
          hadMark: false,
        });
        if (isLoggedIn) {
          navigation.pushModal(EModalRoutes.PrimeModal, {
            screen: EPrimePages.OneKeyId,
          });
          return;
        }
        void loginOneKeyId({ toOneKeyIdPageOnLoginSuccess: false });
      }}
    >
      <span className="ws-profile-avatar">
        <OneKeyIdAvatar size="$8" showSocialBadge={false} />
      </span>
      <span className="tw:truncate tw:font-medium">
        {isLoggedIn ? name : signIn}
      </span>
      {isPrimeUser ? (
        <Suspense fallback={null}>
          <LazyPrimeUserBadge
            showFreeStatus={false}
            iconOnly
            tooltipProps={PRIME_MARK_TOOLTIP}
          />
        </Suspense>
      ) : null}
      {isLoggedIn ? null : <Glyph name="chevronRight" className="tw:ml-auto" />}
    </DropdownMenuItem>
  );
}

function MenuItems({
  marks,
  xfpMissing,
}: {
  marks: IProfileDrawerMarks;
  xfpMissing: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const onLock = useOnLock();
  const [{ isPasswordSet }] = usePasswordPersistAtom();
  // Hidden in review builds, as on the More page.
  const showRedeem = useReviewControl();
  const scanQrCode = useScanQrCodeLazy();
  const {
    activeAccount: { account, network },
  } = useActiveAccount({ num: 0 });
  const { tokens, keys, map } = useHomeTokenListSnapshot();
  const isTravelMode = isTravelModeActive();
  useClosePopoverOnNavigate();

  const updateLabel = marks.appUpdate
    ? intl.formatMessage({ id: UPDATE_LABEL_IDS[marks.appUpdate] })
    : undefined;

  return (
    <>
      {/* Only the user can update a hardware wallet's legacy data. */}
      {xfpMissing ? <WalletXfpStatusReminder /> : null}
      <DropdownMenuGroup>
        <IdentityItem />
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <ActionItem
          testID="desktop-profile-menu-scan"
          trackId="wallet-scan"
          item="scan"
          glyph="qrCode"
          label={intl.formatMessage({ id: ETranslations.scan_scan_qr_code })}
          onPress={() => {
            void scanQrCode.start({
              handlers: scanQrCode.PARSE_HANDLER_NAMES.all,
              autoExecuteParsedAction: true,
              account,
              network,
              tokens: { data: tokens, keys, map },
            });
          }}
        />
        <ActionItem
          testID="desktop-profile-menu-prime"
          trackId="wallet-prime"
          item="prime"
          glyph="prime"
          label={intl.formatMessage({ id: ETranslations.global_prime })}
          onPress={() => {
            navigation.pushFullModal(EModalRoutes.PrimeModal, {
              screen: EPrimePages.PrimeDashboard,
              params: { networkId: network?.id },
            });
          }}
        />
        <ActionItem
          testID="desktop-profile-menu-subsidy-center"
          trackId="wallet-subsidy-center"
          item="subsidyCenter"
          glyph="zap"
          label={intl.formatMessage({
            id: ETranslations.subsidy_center__title,
          })}
          onPress={() => {
            navigation.pushModal(EModalRoutes.MainModal, {
              screen: EModalRewardCenterRoutes.RewardCenter,
            });
          }}
        />
        {showRedeem ? (
          <ActionItem
            testID="desktop-profile-menu-redeem"
            trackId="wallet-redeem"
            item="redeem"
            glyph="ticket"
            label={intl.formatMessage({ id: ETranslations.global_redeem })}
            ignorePress={isTravelMode}
            onPress={() => {
              void import('../../views/Redemption/components/RedemptionCenterDialog').then(
                ({ showRedemptionCenterDialog }) => {
                  showRedemptionCenterDialog({ source: 'more_action' });
                },
              );
            }}
          />
        ) : null}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <ActionItem
          testID="desktop-profile-menu-settings"
          trackId="wallet-settings"
          item="settings"
          glyph="gear"
          label={intl.formatMessage({ id: ETranslations.settings_settings })}
          // Longer languages need the row's width for the update label.
          keys={updateLabel ? undefined : SETTINGS_KEYS}
          badge={
            updateLabel ? (
              <Badge
                variant={
                  marks.appUpdate === 'failed' ? 'destructive' : 'secondary'
                }
                className={
                  marks.appUpdate === 'failed'
                    ? 'tw:text-destructive!'
                    : 'tw:bg-success/10 tw:text-success!'
                }
              >
                {updateLabel}
              </Badge>
            ) : null
          }
          onPress={() => {
            navigation.pushModal(EModalRoutes.SettingModal, {
              screen: EModalSettingRoutes.SettingListModal,
            });
          }}
        />
        <ActionItem
          testID="desktop-profile-menu-support"
          trackId="wallet-customer-support"
          item="support"
          glyph="support"
          label={intl.formatMessage({ id: ETranslations.settings_contact_us })}
          ignorePress={isTravelMode}
          badge={
            marks.support ? (
              <Badge variant="destructive" className="tw:text-destructive!">
                {marks.support > COUNT_CAP ? `${COUNT_CAP}+` : marks.support}
              </Badge>
            ) : null
          }
          onPress={() => {
            void showIntercom();
          }}
        />
        {/* Without a passcode nothing can lock. */}
        {isPasswordSet ? (
          <ActionItem
            testID="desktop-profile-menu-lock"
            trackId="wallet-lock-now"
            item="lock"
            glyph="lock"
            label={intl.formatMessage({ id: ETranslations.settings_lock_now })}
            keys={LOCK_KEYS}
            ignorePress={isTravelMode}
            onPress={() => {
              void onLock();
            }}
          />
        ) : null}
      </DropdownMenuGroup>
    </>
  );
}

function ProfileButton() {
  const intl = useIntl();
  const { user, isLoggedIn } = useOneKeyAuth();
  const [open, setOpen] = useState(false);
  // What an item opens takes the focus itself; closing any other way gives it back to the button.
  const picked = useRef(false);
  const marks = useProfileDrawerMarks({
    trackSeen: true,
    desktopMenuOpen: open,
  });
  const xfpMissing = useWalletMetaSilentRepair();
  const hasDot = marks.avatarReasons.length > 0 || xfpMissing;
  const name = isLoggedIn ? user?.nickname || 'OneKey ID' : 'OneKey ID';

  // The app closes the menu this way too: when a page opens, or from the reminder in it.
  const closePopover = useCallback(async () => setOpen(false), []);
  const popover = useMemo(() => ({ open, closePopover }), [closePopover, open]);
  // A click on a website never reaches this page; it only takes the focus away.
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    globalThis.addEventListener('blur', close);
    return () => globalThis.removeEventListener('blur', close);
  }, [open]);

  const label = [
    intl.formatMessage({ id: ETranslations.address_book_menu_title }),
    marks.avatarReasons.length > 0
      ? intl.formatMessage({ id: ETranslations.settings_contact_us })
      : undefined,
    xfpMissing
      ? intl.formatMessage({
          id: ETranslations.global_hardware_legacy_data_update_banner_title,
        })
      : undefined,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next, { reason }) => {
        picked.current = reason === 'item-press';
        setOpen(next);
      }}
    >
      {/* Signed out there is no name beside the picture. */}
      <Tip label={name} side="top" disabled={isLoggedIn || open}>
        <DropdownMenuTrigger
          className="ws-row"
          data-icon-only={isLoggedIn ? undefined : ''}
          data-testid="desktop-profile-menu-button"
          aria-label={label}
        >
          <span className="ws-ico">
            <span className="ws-avatar" data-dot={hasDot ? '' : undefined}>
              <OneKeyIdAvatar size="$4.5" showSocialBadge={false} />
            </span>
          </span>
          {isLoggedIn ? (
            <SizableText
              className="ws-label"
              size="$bodyMd"
              color="inherit"
              numberOfLines={1}
              flex={1}
              userSelect="none"
            >
              {name}
            </SizableText>
          ) : null}
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent
        side="top"
        className="tw:w-fit tw:max-w-80 tw:min-w-56"
        data-testid="desktop-profile-menu"
        finalFocus={() => !picked.current}
      >
        <PopoverContext.Provider value={popover}>
          <MenuItems marks={marks} xfpMissing={xfpMissing} />
        </PopoverContext.Provider>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Profile() {
  return (
    <MoreActionProvider>
      <HomeFirmwareUpdateDetectHost />
      <ProfileButton />
    </MoreActionProvider>
  );
}
