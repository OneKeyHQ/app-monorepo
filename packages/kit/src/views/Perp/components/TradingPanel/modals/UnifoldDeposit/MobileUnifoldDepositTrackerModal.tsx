// cspell: words unifold Unifold
import { useCallback, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  type IPageNavigationProp,
  NavBackButton,
  Page,
} from '@onekeyhq/components';
import { blockPerpsDeposit } from '@onekeyhq/kit/src/views/Perp/hooks/useShowDepositWithdrawModal';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EModalPerpRoutes,
  type IModalPerpParamList,
} from '@onekeyhq/shared/src/routes/perp';

import { PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS } from '../../../PerpDialogLayout';

import { UnifoldTrackerContent } from './UnifoldTrackerContent';

import type { RouteProp } from '@react-navigation/core';

export default function MobileUnifoldDepositTrackerModal() {
  const intl = useIntl();
  const navigation = useNavigation<IPageNavigationProp<IModalPerpParamList>>();
  const [detailExecutionId, setDetailExecutionId] = useState<string | null>(
    null,
  );
  const route =
    useRoute<
      RouteProp<
        IModalPerpParamList,
        EModalPerpRoutes.MobileUnifoldDepositTracker
      >
    >();
  const closeDetail = useCallback(() => {
    setDetailExecutionId(null);
  }, []);
  const renderDetailHeaderLeft = useCallback(
    () => <NavBackButton onPress={closeDetail} />,
    [closeDetail],
  );
  const closeModal = useCallback(() => {
    navigation.goBack();
  }, [navigation]);
  const renderBackHeaderLeft = useCallback(
    () => <NavBackButton onPress={closeModal} />,
    [closeModal],
  );
  const expectedRecipient = route.params?.expectedRecipient;
  const tradingUiMode = route.params?.tradingUiMode;
  const analyticsEntrySource = route.params?.analyticsEntrySource;
  const openedFromTransfer = route.params?.openedFromTransfer === true;
  const handleDepositPress = useCallback(async () => {
    if (await blockPerpsDeposit()) return;
    if (!expectedRecipient) {
      return;
    }
    if (openedFromTransfer) {
      navigation.goBack();
      return;
    }
    navigation.replace(EModalPerpRoutes.MobileUnifoldDepositTransfer, {
      expectedRecipient,
      tradingUiMode,
      analyticsEntrySource,
    });
  }, [
    expectedRecipient,
    navigation,
    openedFromTransfer,
    tradingUiMode,
    analyticsEntrySource,
  ]);

  return (
    <Page safeAreaEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: detailExecutionId
            ? ETranslations.perp_unifold_deposit_details__title
            : ETranslations.perp_unifold_crypto_deposits__title,
        })}
        headerLeft={
          detailExecutionId ? renderDetailHeaderLeft : renderBackHeaderLeft
        }
      />
      <Page.Body
        px="$4"
        flex={1}
        minHeight={0}
        {...PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS}
      >
        <UnifoldTrackerContent
          isMobile
          recipientAddress={expectedRecipient ?? null}
          fillAvailableHeight
          useExternalHeader
          detailExecutionId={detailExecutionId}
          onDetailExecutionIdChange={setDetailExecutionId}
          onDepositPress={handleDepositPress}
        />
      </Page.Body>
    </Page>
  );
}
