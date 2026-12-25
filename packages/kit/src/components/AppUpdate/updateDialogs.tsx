import { useEffect, useRef, useState } from 'react';

import { throttle } from 'lodash';
import { StyleSheet } from 'react-native';

import {
  Dialog,
  type ILottieViewProps,
  LottieView,
  YStack,
} from '@onekeyhq/components';
import {
  type EAppUpdateStatus,
  isFirstLaunchAfterUpdated,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  type Actions,
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
  runFromSnapshot as runLocal,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getUpdateError } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openStoreUrl } from '@onekeyhq/shared/src/utils/openUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import { runFromSnapshot } from './commandClient';

import type { IntlShape } from 'react-intl';

export const DIALOG_THROTTLE_TIME = timerUtils.getTimeDurationMs({
  seconds: Machine.rules.TaskTiming({ key: 'PromptSeconds' }),
});
export const UPDATE_DIALOG_INTERVAL = timerUtils.getTimeDurationMs({
  day: Machine.rules.TaskTiming({ key: 'DialogDays' }),
});

function resolveLottieModule(module: unknown): ILottieViewProps['source'] {
  const lottieModule = module as { default?: ILottieViewProps['source'] };
  return lottieModule.default ?? module;
}

export function LottieViewIcon({
  themeVariant,
}: {
  themeVariant: 'light' | 'dark';
}) {
  const [source, setSource] = useState<ILottieViewProps['source'] | null>(null);
  const lottieViewRef = useRef<{
    play?: () => void;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSource(null);
    const loader =
      themeVariant === 'light'
        ? import('@onekeyhq/kit/assets/animations/update-notification-light.json')
        : import('@onekeyhq/kit/assets/animations/update-notification-dark.json');
    void loader.then((module) => {
      if (cancelled) {
        return;
      }
      setSource(resolveLottieModule(module));
    });
    return () => {
      cancelled = true;
    };
  }, [themeVariant]);

  // The animation loads asynchronously, so the delay starts once it is ready.
  useEffect(() => {
    if (!source) {
      return;
    }
    const timer = setTimeout(() => {
      lottieViewRef.current?.play?.();
    }, 550);
    return () => clearTimeout(timer);
  }, [source]);

  return (
    <YStack
      // iOS derives the shadow from the translucent animation pixels unless
      // this view has a solid background.
      bg={platformEnv.isNativeIOS ? '$bg' : undefined}
      borderRadius="$5"
      borderCurve="continuous"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      elevation={platformEnv.isNativeAndroid ? undefined : 0.5}
      overflow="hidden"
    >
      {source ? (
        <LottieView
          ref={lottieViewRef as any}
          loop={false}
          autoPlay={false}
          height={56}
          width={56}
          source={source}
        />
      ) : (
        <YStack height={56} width={56} />
      )}
    </YStack>
  );
}

export const showSilentUpdateDialogUI = throttle(
  async ({
    intl,
    summary,
    onConfirm,
    themeVariant,
  }: {
    intl: IntlShape;
    summary: string;
    onConfirm: () => void;
    themeVariant: 'light' | 'dark';
  }) => {
    Dialog.show({
      dismissOnOverlayPress: false,
      renderIcon: <LottieViewIcon themeVariant={themeVariant} />,
      title: intl.formatMessage({
        id: ETranslations.update_notification_dialog_title,
      }),
      description:
        summary ||
        intl.formatMessage({
          id: ETranslations.update_notification_dialog_desc,
        }),
      onConfirmText: intl.formatMessage({
        id: ETranslations.update_update_now,
      }),
      showCancelButton: false,
      onHeaderCloseButtonPress: () => {
        defaultLogger.app.component.closedInUpdateDialog();
      },
      onConfirm,
    });
  },
  DIALOG_THROTTLE_TIME,
);

export const openUpdateStore = async (url: string, forced = false) => {
  const state = forced ? PolicyState.ForcedStore : PolicyState.Store;
  let opened = false;
  const actions: Pick<Actions, 'onOpenStore'> = {
    onOpenStore: async () => {
      try {
        const started = await openStoreUrl(url);
        opened = started === true;
        if (started === undefined) return PolicyEvent.Unconfirmed;
        return PolicyEvent[Machine.rules.RestartResult({ started })];
      } catch {
        return PolicyEvent.Rejected;
      }
    },
  };
  // Desktop and Web must invoke window.open during the original click.
  if (!platformEnv.isNative && !platformEnv.isExtension)
    return runLocal(state, PolicyEvent.Accept, actions);
  const service = backgroundApiProxy.serviceAppUpdate;
  const target = service.getUpdateInfo().catch(() => undefined);
  return runFromSnapshot(state, PolicyEvent.Accept, actions, undefined, {
    onInspectStore: async () => {
      const before = await target;
      const live = await service.getUpdateInfo().catch(() => undefined);
      // An unconfirmed handoff is never a reason to reopen the store.
      if (!before || !live) return PolicyEvent.NotStarted;
      return PolicyEvent[
        Machine.rules.StoreProbe({
          same:
            !!before.latestVersion &&
            before.storeUrl === url &&
            live.storeUrl === url &&
            updateIntent(before) === updateIntent(live),
          active: !!isFirstLaunchAfterUpdated(live),
          started: opened,
        })
      ];
    },
  });
};

export const showUpdateDialogUI = ({
  owner,
  store = false,
  dialog,
  intl,
  themeVariant,
  summary,
  lastUpdateDialogShownAt,
  onConfirm,
}: {
  owner: { intent: string; status: EAppUpdateStatus; storeUrl?: string };
  store?: boolean;
  dialog: Pick<typeof Dialog, 'show'>;
  themeVariant: 'light' | 'dark';
  intl: IntlShape;
  summary: string;
  lastUpdateDialogShownAt?: number;
  onConfirm: () => void;
}) => {
  const now = Date.now();
  Machine.flow(
    'ShowPrompt',
    {
      shown: !!lastUpdateDialogShownAt,
      recent: now - (lastUpdateDialogShownAt ?? 0) < UPDATE_DIALOG_INTERVAL,
    },
    {
      false: () => undefined,
      true: () => {
        dialog.show({
          dismissOnOverlayPress: false,
          renderIcon: <LottieViewIcon themeVariant={themeVariant} />,
          title: intl.formatMessage({
            id: ETranslations.update_notification_dialog_title,
          }),
          description:
            summary ||
            intl.formatMessage({
              id: ETranslations.update_notification_dialog_desc,
            }),
          onConfirmText: intl.formatMessage({
            id: ETranslations.update_update_now,
          }),
          showCancelButton: false,
          onHeaderCloseButtonPress: () => {
            void runFromSnapshot(
              store ? PolicyState.Store : PolicyState.Offer,
              PolicyEvent.Cancel,
              {
                onDismissOffer: async () => {
                  defaultLogger.app.component.closedInUpdateDialog();
                  return null;
                },
              },
            );
          },
          onConfirm,
        });
        void backgroundApiProxy.serviceAppUpdate
          .updateLastDialogShownAt(owner)
          .catch((error: unknown) => {
            defaultLogger.app.appUpdate.log(
              getUpdateError(error, 'download').code,
            );
          });
      },
    },
  );
};
