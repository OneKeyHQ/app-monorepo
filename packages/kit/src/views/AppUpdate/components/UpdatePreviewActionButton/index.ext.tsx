import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import { useHelpLink } from '@onekeyhq/kit/src/hooks/useHelpLink';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { AppUpdateTestIDs } from '../../testIDs';

import type { IUpdatePreviewActionButton } from './type';

export const UpdatePreviewActionButton: IUpdatePreviewActionButton = ({
  isForceUpdate,
  onContactSupport,
}) => {
  const intl = useIntl();
  const helpLink = useHelpLink({
    path: 'articles/11461166',
  });
  const help = Machine.flow(
    'PreviewHelp',
    { forced: !!isForceUpdate },
    {
      true: () => ({
        stacked: true,
        onCancelText: intl.formatMessage({
          id: ETranslations.swap_review_tx_failed_2,
        }),
        onCancel: (_close: () => void) => {
          if (onContactSupport) {
            onContactSupport();
            return;
          }
          void showIntercom();
        },
        cancelButtonProps: {
          testID: AppUpdateTestIDs.contactUsBtn,
        },
      }),
      false: () => ({ stacked: false }),
    },
  );
  const confirm = Machine.flow(
    'PreviewAction',
    {
      extension: true,
      shell: false,
      store: false,
      source: false,
    },
    {
      HelpLink: () => ({
        label: ETranslations.update_manual_update,
        iconAfter: 'ArrowTopRightOutline' as const,
        onPress: () => {
          defaultLogger.app.appUpdate.changelogUpdateClicked({
            action: 'helpLink',
          });
          openUrlExternal(helpLink);
        },
      }),
      Store: () => ({
        label: ETranslations.update_update_now,
        iconAfter: undefined,
        onPress: () => undefined,
      }),
      Transfer: () => ({
        label: ETranslations.update_download_and_verify_text,
        iconAfter: undefined,
        onPress: () => undefined,
      }),
      Ignore: () => ({
        label: ETranslations.update_manual_update,
        iconAfter: undefined,
        onPress: () => undefined,
      }),
    },
  );
  return (
    <Page.Footer
      {...help}
      confirmButtonProps={{
        onPress: confirm.onPress,
        iconAfter: confirm.iconAfter,
      }}
      onConfirmText={intl.formatMessage({
        id: confirm.label,
      })}
    />
  );
};
