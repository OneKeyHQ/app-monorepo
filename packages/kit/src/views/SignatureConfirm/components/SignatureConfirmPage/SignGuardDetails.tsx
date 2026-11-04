import { useIntl } from 'react-intl';

import {
  Checkbox,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps, IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { DAppRiskyAlertDetail } from '../../../DAppConnection/components/DAppRequestLayout/DAppRiskyAlertDetail';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { TransactionSecurityFeatureList } from '../SecurityCheckCard/TransactionSecurityDetails';

import type { ISignGuardFinding } from './signGuardFinding';
import type { ISecurityCheckFinding } from '../SecurityCheckCard/securityCheckModel';

const DOT: Record<
  ISecurityCheckFinding['status'],
  { name: IKeyOfIcons; color: IIconProps['color'] }
> = {
  critical: { name: 'XCircleSolid', color: '$iconCritical' },
  warning: { name: 'ErrorSolid', color: '$iconCaution' },
  unknown: { name: 'QuestionmarkSolid', color: '$iconSubdued' },
  info: { name: 'InfoCircleSolid', color: '$iconSubdued' },
};

// One check, titled by its result; a finding's reason follows in a card on its alert surface.
function Check({ finding }: { finding: ISecurityCheckFinding }) {
  const dot = DOT[finding.status];
  const isFinding =
    finding.status === 'critical' || finding.status === 'warning';
  return (
    <XStack gap="$3" py="$4" alignItems="flex-start">
      <YStack pt="$0.5">
        <Icon name={dot.name} size="$5" color={dot.color} />
      </YStack>
      <YStack flex={1} minWidth={0} gap="$3">
        <SizableText size={isFinding ? '$bodyLgMedium' : '$bodyLg'}>
          {finding.title}
        </SizableText>
        {finding.description ? (
          <YStack
            px="$3.5"
            py="$3"
            borderRadius="$3"
            bg={finding.status === 'critical' ? '$bgCritical' : '$bgStrong'}
          >
            <SizableText size="$bodyMd">{finding.description}</SizableText>
          </YStack>
        ) : null}
        {finding.action?.type === 'transactionSecurity' ? (
          <TransactionSecurityFeatureList result={finding.action.result} />
        ) : null}
        {finding.action?.type === 'site' ? (
          <DAppRiskyAlertDetail
            urlSecurityInfo={finding.action.urlSecurityInfo}
          />
        ) : null}
      </YStack>
    </XStack>
  );
}

// SignGuard's details, shown in place of the request. A malicious finding ends with the statement the hold waits for.
export function SignGuardDetails({
  finding,
  isStatementTicked,
  onStatementChange,
}: {
  finding: ISignGuardFinding;
  isStatementTicked: boolean;
  onStatementChange: (ticked: boolean) => void;
}) {
  const intl = useIntl();
  return (
    <YStack>
      {finding.findings.map((item) => (
        <Check key={item.id} finding={item} />
      ))}
      {finding.kind === 'critical' ? (
        <YStack
          mt="$2"
          mx="$-3"
          px="$3"
          py="$2.5"
          borderRadius="$3"
          bg={isStatementTicked ? '$bgCritical' : '$transparent'}
        >
          <Checkbox
            testID={SignatureConfirmTestIDs.SignGuardStatementCheckbox}
            value={isStatementTicked}
            onChange={(checked) => onStatementChange(Boolean(checked))}
            label={intl.formatMessage({
              id: ETranslations.wallet_i_understand_risks_and_proceed,
            })}
          />
        </YStack>
      ) : null}
    </YStack>
  );
}
