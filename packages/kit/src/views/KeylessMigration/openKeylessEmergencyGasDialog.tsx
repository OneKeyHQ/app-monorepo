import {
  Button,
  Dialog,
  SizableText,
  Toast,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { computeRequiredEmergencyNativeGasAmount } from '@onekeyhq/shared/src/utils/keylessMigrationFunding';
import type { IMigrationShortfall } from '@onekeyhq/shared/src/utils/keylessMigrationFunding';

import { getKeylessMigrationCopy } from './keylessSunsetCopy';

import type { IntlShape } from 'react-intl';

export function openKeylessEmergencyGasDialog(params: {
  shortfall: IMigrationShortfall;
  decimals?: number;
  planId?: string;
  intl: IntlShape;
  copyText: (text: string) => void;
  onDepositedRefresh: () => Promise<void> | void;
}) {
  const { shortfall, planId, intl, copyText, onDepositedRefresh } = params;
  const source = shortfall.items[0];
  if (!source?.sourceAddress || shortfall.deficit === '0') return;
  const copy = getKeylessMigrationCopy(intl.locale);

  defaultLogger.wallet.keylessMigration.previewUserAction({
    planId,
    action: 'openEmergencyTopUp',
  });

  const recommendation = computeRequiredEmergencyNativeGasAmount({
    estimatedTotalGasNative: shortfall.deficit,
    currentNativeBalance: '0',
    decimals: params.decimals ?? 8,
  });
  const amountDisplay =
    `${recommendation} ${source.estimatedFeeSymbol ?? ''}`.trim();

  const firstDialog = Dialog.confirm({
    tone: 'warning',
    title: copy.preview.emergencyStage1Title,
    description: copy.preview.emergencyStage1Desc(
      source.networkName,
      amountDisplay,
    ),
    confirmButtonProps: {
      variant: 'primary',
      testID: 'keyless-emergency-gas-stage1-confirm',
    },
    onConfirmText: copy.preview.emergencyStage1Confirm,
    onConfirm: () => {
      void firstDialog.close();
      const addressDialog = Dialog.show({
        title: copy.preview.emergencyStage2Title(source.networkName),
        renderContent: (
          <YStack gap="$3" pt="$2" testID="keyless-emergency-gas-stage2">
            <YStack
              p="$3"
              borderRadius="$3"
              bg="$bgCautionSubdued"
              borderWidth={1}
              borderColor="$borderCaution"
              gap="$1"
            >
              <SizableText size="$bodyMdMedium" color="$textCaution">
                {copy.preview.emergencyStage2Recommended(amountDisplay)}
              </SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {copy.preview.emergencyStage2Warning}
              </SizableText>
            </YStack>
            <YStack
              p="$3"
              borderRadius="$3"
              bg="$bgSubdued"
              borderWidth={1}
              borderColor="$border"
              gap="$2"
            >
              <SizableText size="$bodySm" color="$textSubdued">
                {copy.preview.sourceWalletAddress}
              </SizableText>
              <SizableText size="$bodyMd" selectable>
                {source.sourceAddress}
              </SizableText>
              <Button
                size="small"
                variant="secondary"
                icon="Copy1Outline"
                testID="keyless-emergency-gas-copy-btn"
                onPress={() => {
                  copyText(source.sourceAddress);
                  Toast.success({
                    title: copy.preview.addressCopied,
                  });
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.global_copy_address,
                })}
              </Button>
            </YStack>
          </YStack>
        ),
        onConfirmText: copy.preview.depositedRefresh,
        onCancelText: intl.formatMessage({
          id: ETranslations.global_close,
        }),
        onConfirm: async () => {
          await addressDialog.close();
          await onDepositedRefresh();
        },
      });
    },
  });
}
