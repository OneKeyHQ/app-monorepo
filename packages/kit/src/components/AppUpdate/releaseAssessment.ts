import {
  EAppUpdateStatus,
  EUpdateStrategy,
  type IAppUpdateInfo,
  isStoreUpdateChannel,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { wireMode } from '@onekeyhq/shared/src/appUpdate/policy';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getUpdateError } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import { runFromSnapshot } from './commandClient';
import { isAutoUpdateStrategy } from './updateStrategy';

export type IAssessedRelease = {
  response?: IAppUpdateInfo;
  isNeedUpdate: boolean;
  isRollback: boolean;
  shell: boolean;
  strategy: EUpdateStrategy;
};

export type IUpdateDetailsSource = 'active' | 'preference' | 'offline';

// Presentation may follow a transfer as it progresses. Keep the artifact and
// consent pinned, and use the full updateIntent for any transfer or install.
export function presentationIntent(info: IAppUpdateInfo) {
  return updateIntent({
    ...info,
    currentUpdateAttemptId: undefined,
    downloadedEvent: undefined,
    readyAt: undefined,
  });
}

export type IReleaseAssessmentOptions = {
  manual?: boolean;
  readRelease: () => Promise<{
    current: boolean;
    release?: IAssessedRelease;
  }>;
  prompted?: (info: IAppUpdateInfo) => boolean;
  canShowMenuDetails?: (info: IAppUpdateInfo) => boolean;
  readLocalInfo?: () => Promise<IAppUpdateInfo | undefined>;
  readAutoPreference?: (
    release: IAssessedRelease,
  ) => Promise<boolean | 'Rejected'>;
  onShowOffer?: (info: IAppUpdateInfo) => Promise<void> | void;
  onShowStore?: (info: IAppUpdateInfo) => Promise<void> | void;
  onShowForced?: (info: IAppUpdateInfo) => Promise<void> | void;
  onShowForcedStore?: (info: IAppUpdateInfo) => Promise<void> | void;
  onShowOptIn?: (info: IAppUpdateInfo) => Promise<void> | void;
  onShowUpdateDetails?: (
    info: IAppUpdateInfo,
    source: IUpdateDetailsSource,
  ) => Promise<void> | void;
  onShowCheckRetry?: () => Promise<void> | void;
  onShowUpToDate?: (info: IAppUpdateInfo) => Promise<void> | void;
  onRequestTransfer?: (info: IAppUpdateInfo) => Promise<void> | void;
};

function logAssessmentFailure(
  action: 'ReadRelease' | 'ReadLocalInfo' | 'ReadPreference',
  error: unknown,
) {
  defaultLogger.app.appUpdate.log(
    `app-update ${action} failed: ${getUpdateError(error, 'download').code}`,
  );
}

export async function runReleaseAssessment(options: IReleaseAssessmentOptions) {
  let assessed: IAssessedRelease | undefined;
  let offlineLocal: IAppUpdateInfo | undefined;
  let detailsSource: IUpdateDetailsSource = 'active';
  let menuDetails = false;

  const targetInfo = () => assessed?.response;

  return runFromSnapshot(PolicyState.Assess, PolicyEvent.Check, {
    onReadRelease: async () => {
      try {
        const snapshot = await options.readRelease();
        assessed = snapshot.release;
        return PolicyEvent[
          Machine.rules.ReleaseResult({
            current: snapshot.current,
            available: !!assessed?.response,
          })
        ];
      } catch (error) {
        logAssessmentFailure('ReadRelease', error);
        return PolicyEvent.Offline;
      }
    },
    onHandleCheckOffline: async () => {
      try {
        offlineLocal = options.manual
          ? await options.readLocalInfo?.()
          : undefined;
      } catch (error) {
        logAssessmentFailure('ReadLocalInfo', error);
        offlineLocal = undefined;
      }
      detailsSource = 'offline';
      return PolicyEvent[
        Machine.rules.CheckOffline({
          manual: !!options.manual,
          local: !!offlineLocal,
          offered: offlineLocal?.status === EAppUpdateStatus.notify,
          done: offlineLocal?.status === EAppUpdateStatus.done,
          details:
            !!offlineLocal && !!options.canShowMenuDetails?.(offlineLocal),
        })
      ];
    },
    onAssessTarget: async () => {
      const response = targetInfo();
      const shell = !!assessed?.shell;
      const strategy = assessed?.strategy ?? EUpdateStrategy.manual;
      if (options.manual) {
        menuDetails = !!response && !!options.canShowMenuDetails?.(response);
        detailsSource = 'active';
        return PolicyEvent[
          Machine.rules.MenuOffer({
            update: !!assessed?.isNeedUpdate,
            details: menuDetails,
            notify: response?.status === EAppUpdateStatus.notify,
            shell,
          })
        ];
      }
      return PolicyEvent[
        Machine.rules.StartOffer({
          update: !!assessed?.isNeedUpdate,
          ready: response?.status === EAppUpdateStatus.ready,
          prompted: !!response && !!options.prompted?.(response),
          shell,
          rollback: !!assessed?.isRollback,
          notify: response?.status === EAppUpdateStatus.notify,
          auto: isAutoUpdateStrategy(strategy),
        })
      ];
    },
    onReadChannel: async () => {
      const response = targetInfo();
      const strategy = assessed?.strategy ?? EUpdateStrategy.manual;
      return PolicyEvent[
        Machine.rules.ChannelResult({
          store: isStoreUpdateChannel(response),
          force: strategy === EUpdateStrategy.force,
        })
      ];
    },
    onReadMode: async () => {
      const strategy = assessed?.strategy ?? EUpdateStrategy.manual;
      return PolicyEvent[Machine.rules.OfferMode({ mode: wireMode(strategy) })];
    },
    onReadPreference: async () => {
      try {
        const pref =
          assessed && options.readAutoPreference
            ? await options.readAutoPreference(assessed)
            : true;
        if (pref === 'Rejected') return PolicyEvent.Rejected;
        detailsSource = 'preference';
        return PolicyEvent[
          Machine.rules.PreferenceOutcome({
            enabled: pref,
            menuDetails: !!options.manual && menuDetails,
          })
        ];
      } catch (error) {
        logAssessmentFailure('ReadPreference', error);
        return PolicyEvent.Offline;
      }
    },
    onShowOffer: async () => {
      const info = targetInfo();
      if (info) await options.onShowOffer?.(info);
      return null;
    },
    onShowStore: async () => {
      const info = targetInfo();
      if (info) await options.onShowStore?.(info);
      return null;
    },
    onShowForced: async () => {
      const info = targetInfo();
      if (info) await options.onShowForced?.(info);
      return null;
    },
    onShowForcedStore: async () => {
      const info = targetInfo();
      if (info) await options.onShowForcedStore?.(info);
      return null;
    },
    onShowOptIn: async () => {
      const info = targetInfo();
      if (info) await options.onShowOptIn?.(info);
      return null;
    },
    onShowUpdateDetails: async () => {
      const info = detailsSource === 'offline' ? offlineLocal : targetInfo();
      if (info) await options.onShowUpdateDetails?.(info, detailsSource);
      return null;
    },
    onShowCheckRetry: async () => {
      await options.onShowCheckRetry?.();
      return null;
    },
    onShowUpToDate: async () => {
      const info = targetInfo();
      if (info) await options.onShowUpToDate?.(info);
      return null;
    },
    onRequestTransfer: async () => {
      const info = targetInfo();
      if (info) await options.onRequestTransfer?.(info);
      return null;
    },
  });
}
