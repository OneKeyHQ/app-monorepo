// What the card and its details say, in the app's own words for an update.
import { useIntl } from 'react-intl';

import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IUpdateProgressUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';

import { kindOf, reasonOf } from './updateState';

import type { IPhase } from './updateState';

const MB = 1024 * 1024;

export type IUpdate = {
  data: IAppUpdateInfo;
  phase: IPhase;
  progress: Pick<IUpdateProgressUpdate, 'percent' | 'total' | 'transferred'>;
  // The one it has just become, while that is said.
  updatedTo?: string;
};

export function useUpdateWords({ data, phase, progress, updatedTo }: IUpdate) {
  const intl = useIntl();
  const t = (id: ETranslations, values?: Record<string, string>) =>
    intl.formatMessage({ id }, values);
  const mb = (bytes: number) => intl.formatNumber(Math.round(bytes / MB));
  const kind = kindOf(data);
  const total = progress.total > 0 ? progress.total : (data.fileSize ?? 0);
  const percent = intl.formatNumber(Math.round(progress.percent) / 100, {
    style: 'percent',
  });
  const restart = t(ETranslations.app_update_restart__action);
  const label: Record<IPhase, string> = {
    available: t(ETranslations.global_update),
    download: t(ETranslations.update_downloading),
    verify: t(ETranslations.update_verifying),
    ready: restart,
    restarting: restart,
    updated: t(ETranslations.app_update_updated__msg, {
      version: updatedTo ?? '',
    }),
    failed: t(ETranslations.app_update_cant_continue__msg),
    unsafe: t(ETranslations.app_update_verify_failed__msg),
  };
  // Why it stopped, and what to do about it. What did not pass the checks is said by the checks.
  const why = {
    network: t(ETranslations.update_network_instability_check_connection),
    disk: t(ETranslations.app_update_disk_space__desc, {
      size: `${intl.formatNumber(Math.ceil(total / MB))} MB`,
    }),
    location: t(ETranslations.app_update_move_to_applications__desc),
  };
  const reason = reasonOf(data);
  const note: Partial<Record<IPhase, string>> = {
    ready:
      kind === 'package'
        ? t(ETranslations.app_update_installs_on_quit__desc)
        : undefined,
    failed: reason ? why[reason] : undefined,
  };
  // At the card's right end.
  const aside: Partial<Record<IPhase, string>> = {
    available: kind === 'hot' ? undefined : data.latestVersion,
    download: percent,
  };
  return {
    label: label[phase],
    aside: aside[phase],
    note: note[phase],
    app: `OneKey ${data.latestVersion ?? ''}`.trim(),
    details: t(ETranslations.app_update_details__title),
    news: t(ETranslations.settings_whats_new),
    finishFirst: t(ETranslations.app_update_finish_first__msg),
    retry: t(ETranslations.global_retry),
    github: t(ETranslations.app_update_download_from_github__action),
    move: t(ETranslations.app_update_move_to_applications__action),
    download: t(ETranslations.global_download),
    signedBy: t(ETranslations.app_update_signed_by__title),
    contents: t(ETranslations.app_update_contents__title),
    verified: t(ETranslations.app_update_contents_unchanged__msg),
    changed: t(ETranslations.app_update_contents_changed__msg),
    unknown: t(ETranslations.global_unknown),
    paused: t(ETranslations.app_update_download_paused__msg),
    size: total > 0 ? `${mb(total)} MB` : undefined,
    soFar:
      progress.total > 0
        ? `${mb(progress.transferred)}/${mb(progress.total)} MB`
        : percent,
    state: {
      wait: t(ETranslations.global_pending),
      now: t(ETranslations.global_processing),
      done: t(ETranslations.global_done),
      bad: t(ETranslations.global_failed),
    },
  };
}
