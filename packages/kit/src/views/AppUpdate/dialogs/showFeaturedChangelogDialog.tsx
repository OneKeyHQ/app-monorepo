import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useIntl } from 'react-intl';
import { Platform } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import {
  Dialog,
  DialogContainer,
  Toast,
  useDialogSheetLayout,
} from '@onekeyhq/components';
import type {
  IDialogContainerProps,
  IDialogInstance,
} from '@onekeyhq/components';
import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import {
  appUpdatePersistAtom,
  useAppUpdatePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import {
  EUpdateFileType,
  getUpdateFileType,
  isAllowedFeaturedHref,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type {
  IFeaturedChangelog,
  IFeaturedItem,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { parseNotificationPayload } from '@onekeyhq/shared/src/utils/notificationsUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { openUpdateStore } from '../../../components/AppUpdate/updateDialogs';
import {
  capsuleRouteFacts,
  isForceUpdateStrategy,
} from '../../../components/AppUpdate/updateStrategy';
import {
  getForceVersion,
  useDesktopUpdateHandoff,
} from '../../../components/AppUpdate/useDesktopUpdateHandoff';
import { useDownloadPackage } from '../../../components/AppUpdate/useDownloadPackage';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useHelpLink } from '../../../hooks/useHelpLink';
import { handleDeepLinkUrl } from '../../../routes/config/deeplink';
import { opensSupportInPanel } from '../../Intercom/client';
import { FeaturedCarousel } from '../components/FeaturedCarousel';
import { FeaturedFooter } from '../components/FeaturedFooter';
import { holdForceUpdateForDownload } from '../hooks/forceUpdateSurfaces';
import {
  markPendingContactSupportHandoff,
  useForceUpdateContactSupport,
  waitForContactSupportHandoff,
} from '../hooks/useForceUpdateContactSupport';

import type { IFeaturedCarouselRef } from '../components/FeaturedCarousel';

// Injected payload for the ops-only Featured Changelog preview page.
// `featuredChangelog` drives the carousel in both modes; `latestVersion` is the
// target version (feeds only the inert pre-install CTA label). Deliberately
// carries NO storeUrl/downloadUrl/updateStrategy — those would come from a
// different (online) version and must never mix into the previewed version. When
// present, the dialog renders ENTIRELY from this object (never
// appUpdatePersistAtom) and every production side effect is neutralized —
// download, store open, DownloadVerify, force-lock, and the onClose refetch —
// EXCEPT the already-upgraded CTA's configured jump, which stays live because
// verifying that target is the whole point of the preview.
export interface IFeaturedChangelogPreviewData {
  featuredChangelog: IFeaturedChangelog;
  latestVersion?: string;
}

export interface IShowFeaturedChangelogDialogParams {
  isPreInstall?: boolean;
  previewData?: IFeaturedChangelogPreviewData;
}

// Set only while the ops preview renders; readers fall back to the atom when it
// is undefined (the production path).
const FeaturedChangelogPreviewContext = createContext<
  IFeaturedChangelogPreviewData | undefined
>(undefined);

function dispatchFeatureCta(activeFeature: IFeaturedItem | undefined) {
  if (!activeFeature) return;
  // Mode-driven dispatch (IWalletBanner pattern). payload is the canonical
  // carrier for the URL/JSON; fall back to href so backends that only set
  // href still work for the URL-opening modes.
  if (activeFeature.mode !== undefined) {
    // Returning here unconditionally made the CTA dead whenever the payload
    // never dispatched.
    const dispatched = parseNotificationPayload(
      activeFeature.mode,
      activeFeature.payload ?? activeFeature.href,
      () => {},
    );
    if (dispatched) {
      return;
    }
    if (isAllowedFeaturedHref(activeFeature.href)) {
      handleDeepLinkUrl({ url: activeFeature.href });
    }
    return;
  }
  if (!isAllowedFeaturedHref(activeFeature.href)) return;
  if (activeFeature.hrefType === 'external') {
    openUrlExternal(activeFeature.href);
  } else {
    handleDeepLinkUrl({ url: activeFeature.href });
  }
}

function useFeaturedCta({
  isPreInstall,
  isLocked,
  activeFeature,
  hasNext,
  onNext,
  closeDialog,
}: {
  isPreInstall: boolean;
  isLocked: boolean;
  activeFeature: IFeaturedItem | undefined;
  hasNext: boolean;
  onNext: () => void;
  closeDialog: () => Promise<void>;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const preview = useContext(FeaturedChangelogPreviewContext);
  const [appUpdateInfo] = useAppUpdatePersistAtom();
  const helpLink = useHelpLink({ path: 'articles/11461166' });
  const downloadActions = useDownloadPackage();
  const { requestTransfer } = downloadActions;
  const handoffDesktopUpdate = useDesktopUpdateHandoff(
    navigation.pushFullModal,
    downloadActions,
  );

  // In preview mode the CTA is inert (see onCtaPress), so the real update
  // fields are intentionally absent — only `latestVersion` (the target) feeds
  // the label. Never read the persisted atom while previewing.
  const storeUrl = preview ? undefined : appUpdateInfo.storeUrl;
  const downloadUrl = preview ? undefined : appUpdateInfo.downloadUrl;
  const jsBundle = preview ? undefined : appUpdateInfo.jsBundle;
  const status = preview ? undefined : appUpdateInfo.status;
  const latestVersion = preview
    ? preview.latestVersion
    : appUpdateInfo.latestVersion;
  const jsBundleVersion = preview ? undefined : appUpdateInfo.jsBundleVersion;

  const updateFileType = useMemo(
    () =>
      getUpdateFileType({
        latestVersion,
        jsBundleVersion,
      }),
    [latestVersion, jsBundleVersion],
  );
  const previewAction = Machine.rules.PreviewAction({
    extension: !!platformEnv.isExtension,
    shell: updateFileType === EUpdateFileType.appShell,
    store: !!storeUrl?.startsWith('https://'),
    source: !!(downloadUrl || jsBundle?.downloadUrl),
  });
  const preInstallLabelId = Machine.flow(
    'PreviewAction',
    {
      extension: !!platformEnv.isExtension,
      shell: updateFileType === EUpdateFileType.appShell,
      store: !!storeUrl?.startsWith('https://'),
      source: !!(downloadUrl || jsBundle?.downloadUrl),
    },
    {
      Store: (): ETranslations => ETranslations.update_update_now,
      HelpLink: (): ETranslations => ETranslations.update_manual_update,
      Ignore: (): ETranslations =>
        ETranslations.update_download_and_verify_text,
      Transfer: (): ETranslations =>
        ETranslations.update_download_and_verify_text,
    },
  );

  let ctaText =
    activeFeature?.ctaText ??
    intl.formatMessage({ id: ETranslations.global_done });
  if (isPreInstall) {
    ctaText = intl.formatMessage({
      id: preInstallLabelId,
    });
  } else if (activeFeature?.ctaAction === 'next') {
    ctaText = intl.formatMessage({
      id: hasNext ? ETranslations.global_next : ETranslations.global_done,
    });
  }

  const onCtaPress = useCallback(async () => {
    if (!isPreInstall && activeFeature?.ctaAction === 'next') {
      if (hasNext) onNext();
      else await closeDialog();
      return;
    }
    // Ops preview: the pre-install CTA must not start a real download / open
    // the store / push DownloadVerify on a production device. The
    // already-upgraded CTA (dispatchFeatureCta) stays LIVE — jumping to the
    // configured target is exactly what ops needs to verify.
    if (preview) {
      await closeDialog();
      if (!isPreInstall) {
        setTimeout(() => dispatchFeatureCta(activeFeature), 300);
      } else {
        Toast.success({
          title: 'Preview mode',
          message: 'In production this starts the real update flow.',
        });
      }
      return;
    }

    // Keep the dialog as the force-update blocker when there's no follow-on
    // route to take over (store / no-action). The download branch closes
    // because DownloadVerify takes over the blocker.
    const closeIfUnlocked = isLocked ? () => undefined : closeDialog;

    if (isPreInstall) {
      await Machine.act(previewAction, {
        Store: async () => {
          if (storeUrl?.startsWith('https://')) {
            await openUpdateStore(storeUrl, isLocked);
          }
          await closeIfUnlocked();
        },
        HelpLink: async () => {
          openUrlExternal(helpLink);
          await closeIfUnlocked();
        },
        Ignore: async () => {
          await closeIfUnlocked();
        },
        Transfer: () =>
          Machine.flow(
            'CapsuleRoute',
            capsuleRouteFacts(appUpdateInfo, !!isLocked),
            {
              Capsule: () =>
                handoffDesktopUpdate(appUpdateInfo, closeDialog, (descriptor) =>
                  intl.formatMessage(descriptor),
                ),
              Standard: async () => {
                void requestTransfer(status, updateIntent(appUpdateInfo));
                const release = acquireDeferredGuideBlocker();
                // The dialog unmounts before the download route takes over.
                const releaseLock = isLocked
                  ? holdForceUpdateForDownload()
                  : undefined;
                try {
                  await closeDialog();
                  await timerUtils.wait(300);
                  navigation.pushModal(EModalRoutes.AppUpdateModal, {
                    screen: EAppUpdateRoutes.DownloadVerify,
                    params: { isForceUpdate: isLocked },
                  });
                } finally {
                  releaseLock?.();
                  release();
                }
              },
            },
          ),
      });
      return;
    }

    await closeDialog();
    setTimeout(() => dispatchFeatureCta(activeFeature), 300);
  }, [
    appUpdateInfo,
    intl,
    preview,
    isPreInstall,
    isLocked,
    previewAction,
    storeUrl,
    status,
    handoffDesktopUpdate,
    requestTransfer,
    helpLink,
    navigation,
    closeDialog,
    activeFeature,
    hasNext,
    onNext,
  ]);

  return { ctaText, onCtaPress };
}

function useFeatures(): IFeaturedItem[] {
  const preview = useContext(FeaturedChangelogPreviewContext);
  const [appUpdateInfo] = useAppUpdatePersistAtom();
  // Memoize so a fresh `?? []` reference doesn't ripple through downstream
  // effects on every unrelated atom-field change. Preview payload wins so the
  // carousel renders the previewed changelog, not the persisted one.
  return useMemo(
    () =>
      preview
        ? preview.featuredChangelog.features
        : (appUpdateInfo.featuredChangelog?.features ?? []),
    [preview, appUpdateInfo.featuredChangelog?.features],
  );
}

function FeaturedChangelogContent({
  isPreInstall,
  isLocked,
  onLockChange,
  onMissingFeatures,
  closeDialog,
}: {
  isPreInstall: boolean;
  isLocked: boolean;
  onLockChange?: (locked: boolean) => void;
  onMissingFeatures: (
    navigation: ReturnType<typeof useAppNavigation>,
    hasContactedSupport: boolean,
  ) => void;
  closeDialog: () => Promise<void>;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isPreview = useContext(FeaturedChangelogPreviewContext) !== undefined;
  const features = useFeatures();
  // The native overlay sheet resizes only after its content settles, so a
  // per-frame content height spring moves the footer inside a sheet frame that
  // has not followed yet (footer jumps, bottom gap). Keep its height constant.
  const sheetLayout = useDialogSheetLayout();
  const lockHeightToTallest = platformEnv.isNative && sheetLayout.isSheet;
  const {
    updateInfo,
    isForceUpdate: isLiveLocked,
    hasContactedSupport,
    handleContactSupport,
  } = useForceUpdateContactSupport({
    initialForceUpdate: isLocked,
    enabled: isPreInstall && !isPreview,
  });

  useEffect(() => {
    onLockChange?.(isLiveLocked);
  }, [isLiveLocked, onLockChange]);

  const [activeIndex, setActiveIndex] = useState(0);
  const activeFeature = features[activeIndex] ?? features[0];
  const carouselRef = useRef<IFeaturedCarouselRef>(null);
  const onActiveFeatureChange = useCallback(
    (_feature: IFeaturedItem, index: number) => setActiveIndex(index),
    [],
  );
  const onNext = useCallback(() => carouselRef.current?.next(), []);

  const { ctaText, onCtaPress } = useFeaturedCta({
    isPreInstall,
    isLocked: isLiveLocked,
    activeFeature,
    hasNext: activeIndex < features.length - 1,
    onNext,
    closeDialog,
  });

  const handleContactSupportPress = useCallback(async () => {
    // The support panel is beside this dialog, which keeps the update lock and
    // the whitelist polling.
    if (opensSupportInPanel()) {
      await handleContactSupport();
      return;
    }
    // Global dialogs cover the RN support route. Transfer
    // the update lock and whitelist polling before opening support above it.
    markPendingContactSupportHandoff();
    const release = acquireDeferredGuideBlocker();
    try {
      await closeDialog();
      navigation.pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.UpdatePreview,
        params: {
          latestVersion: updateInfo?.latestVersion,
          isForceUpdate: isLiveLocked,
        },
      });
    } finally {
      release();
    }
    // Open support only after UpdatePreview has mounted and taken over the
    // lock, instead of guessing how long the modal stack takes to commit.
    await waitForContactSupportHandoff();
    await handleContactSupport();
  }, [
    closeDialog,
    handleContactSupport,
    isLiveLocked,
    navigation,
    updateInfo?.latestVersion,
  ]);

  // Drive an explicit pixel height on the dialog content. The centered dialog
  // card on desktop doesn't transition auto-height when child layout
  // changes, so we give it a single child with a Reanimated-driven height that
  // smoothly animates per frame, and the frame's natural height tracks it.
  const totalCarouselHeight = useSharedValue(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  // The sheet clips (never scrolls) content past its cap, so a locked carousel
  // must fit beside the footer and the dialog chrome or the CTA goes offscreen.
  let carouselMaxHeight: number | undefined;
  if (
    lockHeightToTallest &&
    sheetLayout.maxHeight !== undefined &&
    sheetLayout.bodyHeight > 0 &&
    contentHeight > 0 &&
    footerHeight > 0
  ) {
    const chromeHeight = Math.max(0, sheetLayout.bodyHeight - contentHeight);
    carouselMaxHeight = sheetLayout.maxHeight - chromeHeight - footerHeight;
  }
  const dialogHeightStyle = useAnimatedStyle(() => {
    const carousel = totalCarouselHeight.value;
    if (carousel === 0 || footerHeight === 0) {
      return {};
    }
    return { height: carousel + footerHeight };
  });

  useEffect(() => {
    if (platformEnv.isDesktop && isPreInstall && !isPreview && !features.length)
      onMissingFeatures(navigation, hasContactedSupport);
  }, [
    features.length,
    hasContactedSupport,
    isPreInstall,
    isPreview,
    navigation,
    onMissingFeatures,
  ]);

  if (!features.length) return null;

  const badgeText = intl.formatMessage({
    id: ETranslations.settings_whats_new,
  });

  return (
    <Animated.View
      style={[
        {
          marginLeft: -20,
          marginRight: -20,
          marginBottom: -20,
          overflow: 'hidden',
          ...(Platform.OS !== 'web'
            ? {
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
              }
            : null),
        },
        dialogHeightStyle,
      ]}
      onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}
    >
      <FeaturedCarousel
        ref={carouselRef}
        features={features}
        badgeText={badgeText}
        showCloseButton={!isLiveLocked}
        onClose={() => void closeDialog()}
        onActiveFeatureChange={onActiveFeatureChange}
        totalHeight={totalCarouselHeight}
        lockHeightToTallest={lockHeightToTallest}
        maxHeight={carouselMaxHeight}
      />
      <FeaturedFooter
        ctaText={ctaText}
        onCtaPress={() => void onCtaPress()}
        showFullChangelog={Boolean(!isLiveLocked && !isPreview)}
        showContactSupport={Boolean(isLiveLocked && !isPreview)}
        onContactSupportPress={() => void handleContactSupportPress()}
        isPreInstall={isPreInstall}
        closeDialog={closeDialog}
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
      />
    </Animated.View>
  );
}

interface IFeaturedDialogState {
  isLocked: boolean;
}

function createFeaturedDialogStore(initial: IFeaturedDialogState) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (patch: Partial<IFeaturedDialogState>) => {
      const next = { ...state, ...patch };
      if (next.isLocked === state.isLocked) {
        return;
      }
      state = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

type IFeaturedDialogStore = ReturnType<typeof createFeaturedDialogStore>;

// Dialog.show props are fixed at creation, so the dismissal switches are
// rendered here from the live lock: a force strategy that arrives after the
// dialog opened must close overlay/drag/system-close entry points too.
const FeaturedChangelogDialogContainer = forwardRef<
  IDialogInstance,
  IDialogContainerProps & { store: IFeaturedDialogStore }
>(function FeaturedChangelogDialogContainer({ store, ...props }, ref) {
  const { isLocked } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <DialogContainer
      ref={ref}
      {...props}
      dismissOnOverlayPress={!isLocked}
      disableDrag={isLocked}
      disableSystemClose={isLocked}
      trapFocus={!platformEnv.isNative}
    />
  );
});

export function showFeaturedChangelogDialog(
  params: IShowFeaturedChangelogDialogParams = {},
): IDialogInstance | undefined {
  const { isPreInstall = false, previewData } = params;

  // Preview renders from the injected payload and never touches the atom; the
  // production path reads the persisted atom synchronously (safe because
  // jotaiDefaultStore is always available on the JS thread after app init).
  const atomInfo = previewData
    ? undefined
    : jotaiDefaultStore.get(appUpdatePersistAtom.atom());
  const features = previewData
    ? previewData.featuredChangelog.features
    : (atomInfo?.featuredChangelog?.features ?? []);
  if (features.length === 0) return undefined;

  // Prevent dismissal when a force-update is pending pre-install. Never lock
  // the operator into a preview.
  const isLocked = previewData
    ? false
    : !!atomInfo &&
      isForceUpdateStrategy(atomInfo.updateStrategy) &&
      isPreInstall;
  const isLockedRef = { current: isLocked };
  const dialogStore = createFeaturedDialogStore({
    isLocked,
  });

  const mountTime = Date.now();

  // Mutable ref so the closeDialog closure always sees the live instance.
  const instanceRef: { current: IDialogInstance | undefined } = {
    current: undefined,
  };
  let closing = false;
  const closeDialog = async () => {
    closing = true;
    try {
      await instanceRef.current?.close({ flag: 'programmatic' });
    } catch (error) {
      closing = false;
      throw error;
    }
  };
  const onMissingFeatures = (
    navigation: ReturnType<typeof useAppNavigation>,
    hasContactedSupport: boolean,
  ) => {
    if (closing || !instanceRef.current?.isExist()) return;
    // Refresh can remove the carousel. Replace an existing mandatory dialog
    // before releasing its lock. A newly promoted offer belongs to the observer.
    const live = jotaiDefaultStore.get(appUpdatePersistAtom.atom());
    const version = isLocked && getForceVersion(live);
    if (version) {
      if (hasContactedSupport) markPendingContactSupportHandoff();
      navigation.pushFullModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.UpdatePreview,
        params: {
          latestVersion: version,
          isForceUpdate: true,
          autoClose: true,
        },
      });
    }
    void closeDialog().catch(() => {
      defaultLogger.update.app.log('featured-update empty-dialog-close-failed');
    });
  };

  const dialogInstance = Dialog.show({
    // Block dismissal at the source while locked: on native the sheet animates
    // closed before onBeforeClose runs, so the guard alone cannot keep it open.
    // Once support unlocks the device, the close button reappears instead.
    // A custom container gets only the mount wiring (close, exit, guard) from
    // Dialog.show, so every presentational prop is passed to it directly.
    dialogContainer: ({ ref }) => (
      <FeaturedChangelogDialogContainer
        ref={ref}
        store={dialogStore}
        showFooter={false}
        showHeader={false}
        floatingPanelProps={{
          width: 480,
          overflow: 'hidden',
          // The support panel moves this card (see supportPanelLayout).
          className: 'onekey-update-dialog',
        }}
        renderContent={
          <FeaturedChangelogPreviewContext.Provider value={previewData}>
            <FeaturedChangelogContent
              isPreInstall={isPreInstall}
              isLocked={isLocked}
              onMissingFeatures={onMissingFeatures}
              onLockChange={(nextLocked) => {
                isLockedRef.current = nextLocked;
                dialogStore.set({ isLocked: nextLocked });
              }}
              closeDialog={closeDialog}
            />
          </FeaturedChangelogPreviewContext.Provider>
        }
        // Dialog.show's close forwarder runs alongside this no-op.
        onClose={async () => undefined}
      />
    ),
    onBeforeClose: (extra) =>
      extra?.flag === 'programmatic' || !isLockedRef.current,
    onClose: async () => {
      // Preview mode must stay side-effect-free: whatsNewClosed is
      // @LogToServer (a real analytics event), so skipping it keeps ops
      // verification sessions out of the production What's-New metrics. The
      // refetch is likewise skipped for both preview modes so closing the
      // preview never kicks off a live update fetch.
      if (!previewData) {
        defaultLogger.app.appUpdate.whatsNewClosed({
          durationMs: Date.now() - mountTime,
        });
        if (!isPreInstall) {
          setTimeout(() => {
            void backgroundApiProxy.serviceAppUpdate.fetchAppUpdateInfo(true, {
              background: true,
            });
          }, 250);
        }
      }
    },
  });
  instanceRef.current = dialogInstance;

  return dialogInstance;
}
