import { Notice, NoticeGroup } from '@onekeyhq/components';
import type { INoticeTypeProps } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useSpotlightPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IEarnAlert, IEarnText } from '@onekeyhq/shared/types/staking';

import { EarnText, getEarnPlainText, resolveEarnAlertType } from './EarnText';

function EarnAlertItem({ alert: alertItem }: { alert: IEarnAlert }) {
  const tourName = alertItem.key;
  const typeProps: INoticeTypeProps = {
    type: resolveEarnAlertType(alertItem.badge, 'default'),
  };
  const text =
    typeof alertItem.alert === 'string'
      ? { text: alertItem.alert }
      : (alertItem.alert as IEarnText);
  const action = alertItem.button
    ? {
        primary: alertItem.button.text.text,
        onPrimaryPress: () => {
          if (alertItem.button?.data?.link) {
            openUrlExternal(alertItem.button.data.link);
          }
        },
      }
    : undefined;
  return tourName ? (
    // One that can be closed is pressed as a whole, so its text is plain: a
    // link in it would be a second place to go.
    <Notice
      {...typeProps}
      title={getEarnPlainText(text)}
      action={action}
      onClose={() => {
        void backgroundApiProxy.serviceSpotlight.updateTourTimes({
          tourName,
          manualTimes: 1,
        });
      }}
    />
  ) : (
    <Notice
      {...typeProps}
      renderTitle={(props) => <EarnText {...props} text={text} />}
      action={action}
    />
  );
}

export function EarnAlert({ alerts }: { alerts?: IEarnAlert[] }) {
  const [{ data }] = useSpotlightPersistAtom();
  return (
    <NoticeGroup>
      {alerts?.map((alertItem, index) =>
        // The ones that were closed are left out here: the group can't tell that
        // an item would render nothing.
        alertItem.key && data[alertItem.key] ? null : (
          <EarnAlertItem
            key={`${alertItem.alert}-${index}`}
            alert={alertItem}
          />
        ),
      )}
    </NoticeGroup>
  );
}
