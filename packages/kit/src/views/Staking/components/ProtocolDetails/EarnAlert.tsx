import { Alert, AlertGroup } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useSpotlightPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IEarnAlert, IEarnText } from '@onekeyhq/shared/types/staking';

import { EarnText } from './EarnText';

function EarnAlertItem({ alert: alertItem }: { alert: IEarnAlert }) {
  const tourName = alertItem.key;
  return (
    <Alert
      type={alertItem.badge}
      renderTitle={(props) => {
        return (
          <EarnText
            {...props}
            text={
              typeof alertItem.alert === 'string'
                ? { text: alertItem.alert }
                : (alertItem.alert as IEarnText)
            }
          />
        );
      }}
      action={
        alertItem.button
          ? {
              primary: alertItem.button.text.text,
              onPrimaryPress: () => {
                if (alertItem.button?.data?.link) {
                  openUrlExternal(alertItem.button.data.link);
                }
              },
            }
          : undefined
      }
      onClose={
        tourName
          ? () => {
              void backgroundApiProxy.serviceSpotlight.updateTourTimes({
                tourName,
                manualTimes: 1,
              });
            }
          : undefined
      }
    />
  );
}

export function EarnAlert({ alerts }: { alerts?: IEarnAlert[] }) {
  const [{ data }] = useSpotlightPersistAtom();
  return (
    <AlertGroup>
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
    </AlertGroup>
  );
}
