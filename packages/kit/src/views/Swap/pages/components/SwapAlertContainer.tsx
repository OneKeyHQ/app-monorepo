import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { INoticeTypeProps } from '@onekeyhq/components';
import { Notice, NoticeGroup } from '@onekeyhq/components';
import {
  useSwapActions,
  useSwapSelectTokenDetailFetchingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  ISwapAlertState,
  ISwapTokenBase,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapAlertActionType,
  ESwapAlertLevel,
} from '@onekeyhq/shared/types/swap/types';

export interface ISwapAlertContainerProps {
  alerts: ISwapAlertState[];
}

const alertLevelOrder: Record<ESwapAlertLevel, number> = {
  [ESwapAlertLevel.ERROR]: 0,
  [ESwapAlertLevel.INFO]: 1,
  [ESwapAlertLevel.WARNING]: 2,
};

const SwapAlertContainer = ({ alerts }: ISwapAlertContainerProps) => {
  const alertsSorted = useMemo(
    () =>
      alerts?.toSorted(
        (a, b) =>
          alertLevelOrder[a.alertLevel ?? ESwapAlertLevel.WARNING] -
          alertLevelOrder[b.alertLevel ?? ESwapAlertLevel.WARNING],
      ),
    [alerts],
  );
  const [selectTokenDetailLoading] = useSwapSelectTokenDetailFetchingAtom();
  const intl = useIntl();
  const { selectToToken, selectFromToken } = useSwapActions().current;
  const haveErrorAlert = useMemo(
    () =>
      alertsSorted?.some((item) => item.alertLevel === ESwapAlertLevel.ERROR),
    [alertsSorted],
  );

  const getAlertTypeProps = useCallback(
    ({
      alertLevel,
      action,
      icon,
      isAccountNetworkUnsupported,
    }: ISwapAlertState): INoticeTypeProps => {
      // Nothing has failed here: the user has something to do first.
      if (
        isAccountNetworkUnsupported ||
        action?.actionType === ESwapAlertActionType.LIMIT_NATIVE_WRAPPED
      ) {
        return { type: 'warning' };
      }
      if (alertLevel === ESwapAlertLevel.ERROR) {
        return { type: 'critical' };
      }
      return alertLevel === ESwapAlertLevel.WARNING
        ? { type: 'warning' }
        : { type: 'info', icon };
    },
    [],
  );

  const switchToWrappedToken = useCallback(
    (wrappedToken?: ISwapTokenBase) => {
      if (wrappedToken) {
        void selectFromToken(wrappedToken);
      }
    },
    [selectFromToken],
  );

  const wrapToWrappedToken = useCallback(
    (wrappedToken?: ISwapTokenBase) => {
      if (wrappedToken) {
        void selectToToken(wrappedToken);
      }
    },
    [selectToToken],
  );

  const createAlert = useCallback(
    (item: ISwapAlertState, index: number) => {
      const { title, message, action } = item;
      // Marker-only states carry no copy: a disconnected wallet and a missing
      // address are both handled by the action button.
      if (!message && !title) {
        return null;
      }
      if (
        (selectTokenDetailLoading.from || selectTokenDetailLoading.to) &&
        action?.actionType === ESwapAlertActionType.TOKEN_DETAIL_FETCHING
      ) {
        return null;
      }
      if (haveErrorAlert && item.alertLevel !== ESwapAlertLevel.ERROR) {
        return null;
      }
      if (
        item.action?.actionType === ESwapAlertActionType.LIMIT_NATIVE_WRAPPED &&
        item.action?.actionData?.wrappedToken
      ) {
        const { wrappedToken } = item.action.actionData;
        return (
          <Notice
            key={index}
            {...getAlertTypeProps(item)}
            title={title}
            action={{
              primary: intl.formatMessage(
                { id: ETranslations.Limit_native_token_no_sell_switch },
                { token: wrappedToken.symbol },
              ),
              onPrimaryPress: () => switchToWrappedToken(wrappedToken),
              secondary: intl.formatMessage(
                { id: ETranslations.Limit_native_token_no_sell_wrap },
                { token: wrappedToken.symbol },
              ),
              secondaryVariant: 'secondary',
              onSecondaryPress: () => wrapToWrappedToken(wrappedToken),
            }}
          />
        );
      }

      return (
        <Notice
          key={index}
          {...getAlertTypeProps(item)}
          title={title || message}
          description={title ? message : undefined}
        />
      );
    },
    [
      intl,
      getAlertTypeProps,
      haveErrorAlert,
      selectTokenDetailLoading.from,
      selectTokenDetailLoading.to,
      switchToWrappedToken,
      wrapToWrappedToken,
    ],
  );

  const alertNodes = (
    haveErrorAlert ? alertsSorted.toReversed() : alertsSorted
  ).map((item, index) => createAlert(item, index));
  return <NoticeGroup>{alertNodes}</NoticeGroup>;
};

export default memo(SwapAlertContainer);
