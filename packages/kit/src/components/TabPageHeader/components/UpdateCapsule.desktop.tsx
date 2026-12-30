import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  IconButton,
  Popover,
  SizableText,
  Spinner,
  Toast,
  Tooltip,
  XStack,
  YStack,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useDownloadPackage } from '@onekeyhq/kit/src/components/AppUpdate';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getAppUpdateProgressScope,
  getUpdateFileType,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EUpdateErrorCode,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import { useDownloadProgressDetails } from '@onekeyhq/shared/src/modules3rdParty/auto-update/index.desktop';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import {
  consumeDesktopUpdateBanner,
  peekDesktopUpdateBanner,
  startDesktopUpdateBanner,
} from '../../AppUpdate/AppUpdateForeground';
import {
  hasBlockingUpdateOverlay,
  registerUpdateDetailsHost,
} from '../../AppUpdate/updateDetailsHost';
import { presentationIntent } from '../../AppUpdate/updateStrategy';
import { useDesktopForceUpdateHandoff } from '../../AppUpdate/useDesktopUpdateHandoff';
import { HEADER_WIDE_MEDIA_KEY } from '../headerLayout';

import { UpdateVerifyReceipt } from './UpdateVerifyReceipt';

const GITHUB_RELEASES = 'https://github.com/OneKeyHQ/app-monorepo/releases';
const FOCUS_STYLE = {
  outlineColor: '$focusRing',
  outlineStyle: 'solid',
  outlineWidth: 2,
  outlineOffset: -2,
} as const;

function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () =>
      typeof globalThis.matchMedia === 'function' &&
      globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const media = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function ensureCapsuleStyles() {
  if (document.getElementById('ok-update-capsule-style')) return;
  const style = document.createElement('style');
  style.id = 'ok-update-capsule-style';
  style.textContent = `
    @keyframes okUpdateShieldPulse { 0%, 100% { opacity: 1 } 50% { opacity: .4 } }
    @keyframes okUpdateNotifyExit { from { opacity: 1 } to { opacity: 0 } }
    @media (prefers-reduced-motion: reduce) { .ok-update-shield-pulse { animation: none !important } }
  `;
  document.head.appendChild(style);
}

function DownloadCircle({ percent }: { percent: number }) {
  const theme = useTheme();
  return (
    <XStack width={20} height={20} alignItems="center" justifyContent="center">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke={theme.neutral5.val}
          strokeWidth="2"
        />
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke={theme.iconSubdued.val}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="50.27"
          strokeDashoffset={
            50.27 * (1 - Math.max(0, Math.min(percent, 100)) / 100)
          }
          transform="rotate(-90 10 10)"
        />
      </svg>
    </XStack>
  );
}

function getCapsuleMode(data: IAppUpdateInfo) {
  const visual = {
    mode: 'download',
    offer: false,
    ready: false,
    retrying: false,
  };
  return Machine.flow(
    'Capsule',
    {
      status: data.status,
      shell: getUpdateFileType(data) === EUpdateFileType.appShell,
      integrity:
        data.updateError?.code === EUpdateErrorCode.integrityFailed ||
        data.updateError?.code === EUpdateErrorCode.securityRejected,
      exhausted: !!data.downloadRetryExhausted,
      retryable: !!data.updateError && isRetryableUpdateError(data.updateError),
    },
    {
      Offer: () => ({ ...visual, offer: true }),
      Download: () => visual,
      Verify: () => ({ ...visual, mode: 'verify' }),
      Ready: () => ({ ...visual, mode: 'ready', ready: true }),
      Manual: () => ({ ...visual, mode: 'manual' }),
      SecurityError: () => ({ ...visual, mode: 'securityError' }),
      Error: () => ({ ...visual, mode: 'error' }),
      RetryDownload: () => ({ ...visual, retrying: true }),
      RetryVerify: () => ({ ...visual, mode: 'verify', retrying: true }),
    },
  );
}

export function UpdateCapsule({
  data,
  showUpdate,
  onWhatsNew,
  onManualInstall,
  detailsOnly = false,
}: {
  data: IAppUpdateInfo;
  showUpdate: boolean;
  onWhatsNew: () => void;
  onManualInstall?: () => void;
  detailsOnly?: boolean;
}) {
  const intl = useIntl();
  const anchorId = useId();
  const isRouteFocused = useRouteIsFocused();
  const navigation = useAppNavigation();
  const onForceUpdate = useDesktopForceUpdateHandoff(navigation.pushFullModal);
  const [{ enableAutoDownloadAppUpdate }] = useSettingsPersistAtom();
  const needsManualDownload =
    data.status === EAppUpdateStatus.notify &&
    (data.updateStrategy === EUpdateStrategy.manual ||
      enableAutoDownloadAppUpdate === false);
  const reducedMotion = useReducedMotion();
  const wide = useMedia()[HEADER_WIDE_MEDIA_KEY];
  // Keep details open as one package progresses, never across a replacement.
  const release = presentationIntent(data);
  const [openFor, setOpenFor] = useState<string>();
  const open = openFor === release;
  const setOpen = useCallback(
    (next: boolean) => setOpenFor(next ? release : undefined),
    [release],
  );
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [leavingNotify, setLeavingNotify] = useState(false);
  const [completedVersion, setCompletedVersion] = useState<string>();
  const [visibleCompleted, setVisibleCompleted] = useState<
    'shown' | 'exiting' | false
  >(false);
  const busyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const notifyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const previousOffer = useRef<string | undefined>(undefined);
  const keyboardStarting = useRef(false);
  const { downloadPackage, installPackage } = useDownloadPackage();
  const progressScope = useMemo(
    () =>
      getAppUpdateProgressScope({
        latestVersion: data.latestVersion,
        jsBundleVersion: data.jsBundleVersion,
      }) ?? { latestVersion: data.latestVersion },
    [data.latestVersion, data.jsBundleVersion],
  );
  const progress = useDownloadProgressDetails(progressScope);
  const { percent } = progress;
  const {
    mode,
    ready: isReady,
    retrying: isRetrying,
    offer,
  } = getCapsuleMode(data);
  const intent = updateIntent(data);

  const isVisibleHost = useCallback(() => {
    const host = document.getElementById(anchorId);
    return (
      isRouteFocused &&
      document.visibilityState === 'visible' &&
      Boolean(host?.offsetParent) &&
      !host?.closest('[inert]')
    );
  }, [anchorId, isRouteFocused]);

  useEffect(() => {
    if (detailsOnly) return;
    ensureCapsuleStyles();
    let interval: ReturnType<typeof setInterval> | undefined;
    const checkCompleted = () => {
      const pending = peekDesktopUpdateBanner();
      if (!pending) {
        setVisibleCompleted(false);
        if (interval) clearInterval(interval);
        interval = undefined;
        return;
      }
      if (!interval) interval = setInterval(checkCompleted, 100);
      if (!isVisibleHost()) {
        setVisibleCompleted(false);
        return;
      }
      const banner = pending.expiresAt ? pending : startDesktopUpdateBanner();
      if (!banner) return;
      const expiresAt = banner.expiresAt;
      if (!expiresAt) return;
      setCompletedVersion(banner.version);
      setVisibleCompleted(expiresAt - Date.now() <= 100 ? 'exiting' : 'shown');
    };
    checkCompleted();
    appEventBus.on(EAppEventBusNames.AppUpdateCompleted, checkCompleted);
    globalThis.addEventListener('focus', checkCompleted);
    document.addEventListener('visibilitychange', checkCompleted);
    return () => {
      appEventBus.off(EAppEventBusNames.AppUpdateCompleted, checkCompleted);
      globalThis.removeEventListener('focus', checkCompleted);
      document.removeEventListener('visibilitychange', checkCompleted);
      if (interval) clearInterval(interval);
    };
  }, [detailsOnly, isVisibleHost]);

  useEffect(
    () => () => {
      clearTimeout(busyTimer.current);
      clearTimeout(notifyTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (detailsOnly) return;
    return registerUpdateDetailsHost((target, shouldOpen) => {
      if (
        target.latestVersion !== data.latestVersion ||
        target.jsBundleVersion !== data.jsBundleVersion ||
        !showUpdate ||
        !isVisibleHost()
      )
        return false;
      if (
        open &&
        document.activeElement?.closest(
          '[data-testid="update-details-content"]',
        )
      ) {
        return true;
      }
      if (hasBlockingUpdateOverlay()) return false;
      const selector = shouldOpen
        ? '[data-testid="header-update-details"]'
        : '[data-testid="header-update-details"], [data-testid="header-update-button"]';
      const anchor = document.getElementById(anchorId);
      const button = anchor?.matches(selector)
        ? anchor
        : anchor?.querySelector<HTMLButtonElement>(selector);
      if (
        !(button instanceof HTMLButtonElement) ||
        button.disabled ||
        button.inert
      )
        return false;
      const rect = button.getBoundingClientRect();
      const topButton = document
        .elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        )
        ?.closest(selector);
      if (topButton !== button) return false;
      if (shouldOpen) {
        button.focus();
        setOpen(true);
      }
      return true;
    });
  }, [
    anchorId,
    data.latestVersion,
    data.jsBundleVersion,
    detailsOnly,
    isVisibleHost,
    open,
    setOpen,
    showUpdate,
  ]);

  useEffect(() => {
    if (!isRouteFocused || !showUpdate || offer || !open) setOpenFor(undefined);
  }, [isRouteFocused, showUpdate, offer, open]);

  const visibleOffer = showUpdate && offer && !detailsOnly && !visibleCompleted;
  useEffect(() => {
    if (previousOffer.current === release && !offer && showUpdate) {
      setLeavingNotify(true);
      clearTimeout(notifyTimer.current);
      notifyTimer.current = setTimeout(() => setLeavingNotify(false), 100);
      if (keyboardStarting.current) {
        requestAnimationFrame(() => {
          document
            .getElementById(anchorId)
            ?.querySelector<HTMLButtonElement>(
              '[data-testid="header-update-details"]',
            )
            ?.focus();
        });
      }
    }
    if (!visibleOffer) keyboardStarting.current = false;
    previousOffer.current = visibleOffer ? release : undefined;
  }, [anchorId, offer, release, showUpdate, visibleOffer]);

  const showBusy = useCallback(() => {
    if (detailsOnly) {
      Toast.message({
        title: intl.formatMessage({
          id: ETranslations.app_update_finish_first__msg,
        }),
      });
      return;
    }
    setOpen(false);
    setBusy(true);
    clearTimeout(busyTimer.current);
    busyTimer.current = setTimeout(() => setBusy(false), 3000);
  }, [detailsOnly, intl, setOpen]);

  const withRestartGate = useCallback(
    (proceed: () => Promise<void>) =>
      Machine.flow(
        'RestartGate',
        {
          source: 'Capsule',
          desktop: true,
          forced: data.updateStrategy === EUpdateStrategy.force,
        },
        {
          Allow: proceed,
          Probe: async () => {
            const allowed =
              await backgroundApiProxy.serviceAppUpdate.canRestartForUpdate();
            await Machine.flow(
              'RestartProbe',
              { allowed },
              { Proceed: proceed, Busy: showBusy },
            );
          },
        },
      ),
    [data.updateStrategy, showBusy],
  );
  const restart = useCallback(async () => {
    if (restarting) return;
    setRestarting(true);
    try {
      await withRestartGate(() =>
        installPackage(
          () => {},
          () => {},
          { userInitiated: true, installSource: 'capsule', intent },
        ),
      );
    } finally {
      setRestarting(false);
    }
  }, [installPackage, restarting, withRestartGate, intent]);

  const moveToApplications = useCallback(async () => {
    if (moving) return;
    setMoving(true);
    try {
      await withRestartGate(async () => {
        await globalThis.desktopApiProxy.appUpdate.moveToApplicationsFolder();
      });
    } catch {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.app_update_cant_continue__msg,
        }),
      });
    } finally {
      setMoving(false);
    }
  }, [intl, moving, withRestartGate]);

  const retryInFlight = useRef(false);
  const retry = useCallback(async () => {
    if (retryInFlight.current) return;
    // Claim the in-flight slot synchronously: the awaits below are
    // interleaving points where a second click would otherwise pass the guard.
    retryInFlight.current = true;
    try {
      await downloadPackage({ userInitiated: true, intent, onForceUpdate });
    } finally {
      retryInFlight.current = false;
    }
  }, [downloadPackage, intent, onForceUpdate]);

  const startDownload = useCallback(async () => {
    setStarting(true);
    try {
      await retry();
    } finally {
      setStarting(false);
    }
  }, [retry]);

  const closeAndShowWhatsNew = useCallback(() => {
    setOpen(false);
    onWhatsNew();
  }, [onWhatsNew, setOpen]);

  const showCompletedWhatsNew = useCallback(() => {
    if (completedVersion) consumeDesktopUpdateBanner(completedVersion);
    setVisibleCompleted(false);
    onWhatsNew();
  }, [completedVersion, onWhatsNew]);

  const isError = mode === 'error' || mode === 'securityError';
  const detailsLabel = intl.formatMessage({
    id: ETranslations.app_update_details__title,
  });
  const restartLabel = intl.formatMessage({
    id: ETranslations.app_update_restart__action,
  });
  let stateLabel: string;
  if (mode === 'ready') {
    stateLabel = restartLabel;
  } else if (mode === 'verify') {
    stateLabel = intl.formatMessage({ id: ETranslations.update_verifying });
  } else if (isError) {
    stateLabel = intl.formatMessage({
      id:
        mode === 'securityError'
          ? ETranslations.app_update_verify_failed__msg
          : ETranslations.app_update_cant_continue__msg,
    });
  } else {
    stateLabel = intl.formatMessage(
      { id: ETranslations.update_downloading_package },
      { progress: percent },
    );
  }
  let errorDescription = intl.formatMessage({
    id: ETranslations.app_update_cant_continue__msg,
  });
  if (data.updateError?.code === EUpdateErrorCode.installLocation) {
    errorDescription = intl.formatMessage({
      id: ETranslations.app_update_move_to_applications__desc,
    });
  } else if (
    data.updateError?.code === EUpdateErrorCode.storageError &&
    data.updateError.step !== 'cleanup'
  ) {
    errorDescription = intl.formatMessage(
      { id: ETranslations.app_update_disk_space__desc },
      {
        size: `${intl.formatNumber(data.fileSize ? Math.ceil(data.fileSize / (1024 * 1024)) : 0)} MB`,
      },
    );
  }
  let detailIcon: ReactNode;
  if (mode === 'download') {
    detailIcon = <DownloadCircle percent={percent} />;
  } else if (mode === 'verify') {
    detailIcon = (
      <XStack
        className="ok-update-shield-pulse"
        style={
          reducedMotion
            ? undefined
            : { animation: 'okUpdateShieldPulse 1.4s ease-in-out infinite' }
        }
      >
        <Icon name="ShieldCheckDoneOutline" size="$5" color="$iconSubdued" />
      </XStack>
    );
  } else if (mode === 'securityError') {
    detailIcon = (
      <Icon name="ShieldExclamationOutline" size="$5" color="$iconCritical" />
    );
  } else if (mode === 'error') {
    detailIcon = <Icon name="ErrorOutline" size="$5" color="$iconCritical" />;
  } else {
    detailIcon = <Icon name="DotHorOutline" size="$4.5" color="$iconInverse" />;
  }
  const tooltip = isReady ? detailsLabel : stateLabel;
  const detailsButton = (
    <Button
      testID="header-update-details"
      variant={isReady ? 'accent' : 'tertiary'}
      m={0}
      childrenAsText={false}
      width={30}
      height={30}
      minWidth={30}
      p={0}
      borderRadius="$full"
      borderTopLeftRadius={isReady ? 0 : 15}
      borderBottomLeftRadius={isReady ? 0 : 15}
      aria-label={`${stateLabel} · ${detailsLabel}`}
      aria-haspopup="dialog"
      aria-disabled={restarting}
      tabIndex={restarting ? -1 : 0}
      focusVisibleStyle={FOCUS_STYLE}
      onPress={() => {
        if (!restarting) setOpen(true);
      }}
    >
      {detailIcon}
    </Button>
  );

  const detailsContent = (
    <YStack gap="$6" testID="update-details-content">
      <XStack alignItems="center" justifyContent="space-between">
        <SizableText size="$headingMd">OneKey {data.latestVersion}</SizableText>
        <Button
          testID="header-update-whats-new"
          size="small"
          variant="tertiary"
          iconAfter="ChevronRightSmallOutline"
          onPress={closeAndShowWhatsNew}
        >
          {intl.formatMessage({
            id: ETranslations.settings_whats_new,
          })}
        </Button>
      </XStack>
      <UpdateVerifyReceipt
        data={data}
        progress={progress}
        reducedMotion={reducedMotion}
      />
      {isReady ? (
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.app_update_installs_on_quit__desc,
          })}
        </SizableText>
      ) : null}
      {detailsOnly && needsManualDownload ? (
        <Button
          testID="update-details-download"
          size="small"
          variant="accent"
          alignSelf="flex-start"
          loading={starting}
          onPress={() => void startDownload()}
        >
          {intl.formatMessage({ id: ETranslations.global_update })}
        </Button>
      ) : null}
      {detailsOnly && mode === 'manual' && onManualInstall ? (
        <Button
          testID="update-details-manual"
          size="small"
          variant="accent"
          alignSelf="flex-start"
          onPress={onManualInstall}
          focusVisibleStyle={FOCUS_STYLE}
        >
          {intl.formatMessage({ id: ETranslations.update_manual_update })}
        </Button>
      ) : null}
      {detailsOnly && isReady ? (
        <Button
          testID="update-details-restart"
          size="small"
          variant="accent"
          alignSelf="flex-start"
          disabled={restarting}
          onPress={() => void restart()}
          focusVisibleStyle={FOCUS_STYLE}
        >
          {restartLabel}
        </Button>
      ) : null}
      {mode === 'securityError' ? (
        <YStack gap="$3">
          <SizableText size="$bodyMd">
            {intl.formatMessage({
              id: ETranslations.app_update_verify_failed__msg,
            })}
          </SizableText>
          <SizableText size="$bodyMd">
            {intl.formatMessage({
              id: ETranslations.app_update_cant_continue__msg,
            })}
          </SizableText>
          <Button
            testID="header-update-github"
            size="small"
            variant="secondary"
            alignSelf="flex-start"
            onPress={() => openUrlExternal(GITHUB_RELEASES)}
          >
            {intl.formatMessage({
              id: ETranslations.app_update_download_from_github__action,
            })}
          </Button>
        </YStack>
      ) : null}
      {mode === 'error' || isRetrying ? (
        <YStack gap="$3">
          {!isRetrying ? (
            <SizableText size="$bodyMd" style={{ textWrap: 'pretty' }}>
              {errorDescription}
            </SizableText>
          ) : null}
          {Machine.flow(
            'CapsuleRecovery',
            {
              location:
                data.updateError?.code === EUpdateErrorCode.installLocation,
            },
            {
              Move: () => (
                <Button
                  testID="header-update-move-to-applications"
                  size="small"
                  variant="secondary"
                  alignSelf="flex-start"
                  disabled={moving}
                  onPress={() => void moveToApplications()}
                >
                  {intl.formatMessage({
                    id: ETranslations.app_update_move_to_applications__action,
                  })}
                </Button>
              ),
              Retry: () => (
                <Button
                  testID="header-update-retry"
                  size="small"
                  variant="secondary"
                  alignSelf="flex-start"
                  onPress={() => void retry()}
                >
                  {intl.formatMessage({ id: ETranslations.global_retry })}
                </Button>
              ),
            },
          )}
        </YStack>
      ) : null}
    </YStack>
  );

  if (detailsOnly) return detailsContent;

  if (completedVersion && visibleCompleted) {
    const completedLabel = intl.formatMessage(
      { id: ETranslations.app_update_updated__msg },
      { version: completedVersion },
    );
    return (
      <Tooltip
        triggerAsChild
        placement="bottom"
        renderContent={completedLabel}
        renderTrigger={
          <Button
            id={anchorId}
            testID="header-update-completed"
            size="small"
            variant="tertiary"
            childrenAsText={false}
            m={0}
            mr="$3"
            px={wide ? '$2.5' : 0}
            width={wide ? undefined : 30}
            height={30}
            borderRadius="$full"
            aria-label={completedLabel}
            onPress={showCompletedWhatsNew}
            style={{
              opacity: visibleCompleted === 'exiting' ? 0 : 1,
              transform:
                visibleCompleted === 'exiting' && !reducedMotion
                  ? 'scale(.95)'
                  : undefined,
              transition: 'opacity 100ms ease-out, transform 100ms ease-out',
            }}
          >
            <Icon
              name="CheckRadioSolid"
              size="$4.5"
              color="$iconSuccess"
              mr={wide ? '$2' : 0}
            />
            {wide ? (
              <SizableText size="$bodyMdMedium" color="$text">
                {completedLabel}
              </SizableText>
            ) : null}
          </Button>
        }
      />
    );
  }

  if (!showUpdate)
    return (
      <XStack
        id={anchorId}
        position="absolute"
        width={0}
        height={0}
        pointerEvents="none"
      />
    );

  if (offer) {
    const updateLabel = intl.formatMessage({ id: ETranslations.global_update });
    const triggerProps = {
      id: anchorId,
      size: 'small',
      variant: 'accent',
      mr: '$3',
      height: 30,
      'aria-label': updateLabel,
      loading: starting,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        keyboardStarting.current = event.key === 'Enter' || event.key === ' ';
      },
      onPress: () => void startDownload(),
    } as const;

    return (
      <Tooltip
        triggerAsChild
        placement="bottom"
        renderContent={updateLabel}
        renderTrigger={
          wide ? (
            <Button testID="header-update-button" {...triggerProps}>
              {updateLabel}
            </Button>
          ) : (
            <IconButton
              testID="header-update-button"
              {...triggerProps}
              width={30}
              p={0}
              icon="ArrowTopCircleOutline"
              iconSize="$4.5"
              hotKey
            />
          )
        }
      />
    );
  }

  return (
    <YStack id={anchorId} mr="$3" position="relative" flexShrink={0}>
      <XStack
        alignItems="center"
        height={30}
        overflow="hidden"
        borderRadius="$full"
        pointerEvents={restarting ? 'none' : 'auto'}
        style={{
          opacity: restarting ? 0.4 : 1,
          clipPath: isReady
            ? 'inset(0 round 15px)'
            : 'inset(0 0 0 calc(100% - 30px) round 15px)',
          transition: reducedMotion
            ? 'opacity 150ms ease'
            : 'clip-path 280ms cubic-bezier(.32,.72,0,1), opacity 150ms ease',
        }}
      >
        {isReady ? (
          <>
            <Tooltip
              triggerAsChild
              placement="bottom"
              disabled={open}
              renderContent={restartLabel}
              renderTrigger={
                <Button
                  testID="header-update-restart"
                  variant="accent"
                  childrenAsText={false}
                  height={30}
                  width={wide ? undefined : 30}
                  px={wide ? '$2.5' : 0}
                  borderRadius={0}
                  borderTopLeftRadius={15}
                  borderBottomLeftRadius={15}
                  disabled={!isReady}
                  aria-hidden={!isReady}
                  aria-disabled={restarting || !isReady}
                  inert={!isReady || restarting}
                  tabIndex={isReady && !restarting ? 0 : -1}
                  aria-label={restartLabel}
                  onPress={() => void restart()}
                  focusVisibleStyle={FOCUS_STYLE}
                  style={{
                    opacity: isReady ? 1 : 0,
                    transition: reducedMotion
                      ? 'opacity 150ms ease'
                      : 'opacity 170ms ease-out 70ms',
                  }}
                >
                  {restarting && !reducedMotion ? (
                    <XStack
                      width={18}
                      height={18}
                      alignItems="center"
                      justifyContent="center"
                      mr={wide ? '$2' : 0}
                    >
                      <Spinner size="small" color="$iconInverse" />
                    </XStack>
                  ) : (
                    <Icon
                      name={
                        wide ? 'ShieldCheckDoneSolid' : 'RestartToUpdateCustom'
                      }
                      size="$4.5"
                      color="$iconInverse"
                      mr={wide ? '$2' : 0}
                    />
                  )}
                  {wide ? (
                    <SizableText size="$bodyMdMedium" color="$textInverse">
                      {restartLabel}
                    </SizableText>
                  ) : null}
                </Button>
              }
            />
            <XStack
              width={1}
              height={30}
              bg="$bgAccent"
              alignItems="center"
              justifyContent="center"
              opacity={isReady ? 1 : 0}
            >
              <XStack width={1} height={16} bg="$textInverse" opacity={0.28} />
            </XStack>
          </>
        ) : null}
        <Popover
          title={detailsLabel}
          showHeader={false}
          placement="bottom-end"
          offset={6}
          open={open}
          onOpenChange={setOpen}
          floatingPanelProps={{
            width: '$96',
            maxWidth: 384,
            p: '$5',
            bg: '$bg',
            role: 'dialog',
            trapFocus: true,
            'aria-label': detailsLabel,
            style: { transformOrigin: 'calc(100% - 15px) top' },
          }}
          renderTrigger={
            <Tooltip
              triggerAsChild
              placement="bottom"
              disabled={open}
              renderTrigger={<XStack>{detailsButton}</XStack>}
              renderContent={tooltip}
            />
          }
          renderContent={detailsContent}
        />
      </XStack>
      {leavingNotify ? (
        <Button
          testID="header-update-notify-exit"
          pointerEvents="none"
          variant="accent"
          position="absolute"
          right={0}
          height={30}
          style={{
            animation: reducedMotion
              ? 'none'
              : 'okUpdateNotifyExit 100ms ease forwards',
            opacity: reducedMotion ? 0 : undefined,
          }}
          tabIndex={-1}
          aria-hidden
        >
          {' '}
          {intl.formatMessage({ id: ETranslations.global_update })}{' '}
        </Button>
      ) : null}
      {busy ? (
        <YStack
          position="absolute"
          top={36}
          right={0}
          width={246}
          p="$3"
          borderRadius="$3"
          bg="$bgStrong"
        >
          <SizableText size="$bodySm">
            {intl.formatMessage({
              id: ETranslations.app_update_finish_first__msg,
            })}
          </SizableText>
        </YStack>
      ) : null}
    </YStack>
  );
}
