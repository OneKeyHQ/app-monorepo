import { useIntl } from 'react-intl';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export const multichainBenefit = {
  title: ETranslations.subsidy_multichain__title,
  networks: ['Ethereum', 'Arbitrum', 'Base', 'BSC', 'Polygon', 'Robinhood'],
  scope: ETranslations.subsidy_eligible_operations__desc,
  rules: [
    ETranslations.subsidy_signin_rules__desc,
    ETranslations.subsidy_coverage_rules__desc,
  ],
};

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <XStack gap="$4" alignItems="flex-start" py="$3">
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        flex={2}
        flexBasis={0}
        minWidth={0}
      >
        {label}
      </SizableText>
      <SizableText
        size="$bodyMdMedium"
        flex={3}
        flexBasis={0}
        minWidth={0}
        textAlign="right"
      >
        {value}
      </SizableText>
    </XStack>
  );
}

export function MultichainDetails() {
  const intl = useIntl();
  return (
    <YStack gap="$5" testID="subsidy-drawer-multichain">
      <YStack>
        <DetailRow
          label={intl.formatMessage({
            id: ETranslations.subsidy_networks__title,
          })}
          value={multichainBenefit.networks.join(', ')}
        />
        <DetailRow
          label={intl.formatMessage({
            id: ETranslations.subsidy_operations__title,
          })}
          value={intl.formatMessage({ id: multichainBenefit.scope })}
        />
      </YStack>
      <YStack gap="$3">
        <SizableText size="$headingSm">
          {intl.formatMessage({
            id: ETranslations.subsidy_instructions__title,
          })}
        </SizableText>
        {multichainBenefit.rules.map((rule) => (
          <SizableText key={rule} size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: rule })}
          </SizableText>
        ))}
      </YStack>
    </YStack>
  );
}
