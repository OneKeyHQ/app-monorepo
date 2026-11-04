import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Checkbox,
  Icon,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps, IKeyOfIcons } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { DAppRiskyAlertDetail } from '../../../DAppConnection/components/DAppRequestLayout/DAppRiskyAlertDetail';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { useOpenPrimeTransactionSecurity } from '../SecurityCheckCard/SecurityCheckCard';
import { TransactionSecurityFeatureList } from '../SecurityCheckCard/TransactionSecurityDetails';

import { SIGN_GUARD_PENDING_COPY } from './signGuardCopy';

import type {
  ISignGuardAllowance,
  ISignGuardFinding,
} from './signGuardFinding';
import type {
  ISecurityCheckFinding,
  ISecurityCheckViewModel,
} from '../SecurityCheckCard/securityCheckModel';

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
  goAheadSlotRef,
}: {
  finding: ISignGuardFinding;
  isStatementTicked: boolean;
  onStatementChange: (ticked: boolean) => void;
  // With a mouse and a keyboard, the way ahead follows the statement here instead of sitting over Reject.
  goAheadSlotRef?: (slot: TamaguiElement | null) => void;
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
      {finding.kind === 'critical' && goAheadSlotRef ? (
        <YStack ref={goAheadSlotRef} mt="$3" />
      ) : null}
    </YStack>
  );
}

function hostOf(origin: string | undefined) {
  if (!origin) {
    return '';
  }
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

function allowanceSentence(
  allowance: ISignGuardAllowance,
  kind: ISecurityCheckViewModel['kind'],
) {
  const copy = SIGN_GUARD_PENDING_COPY;
  const subject =
    kind === 'message' ? copy.thisSignature : copy.thisTransaction;
  switch (allowance.kind) {
    case 'tokens':
      return allowance.amount
        ? copy.allowsTokens(
            subject,
            String(numberFormat(allowance.amount, { formatter: 'balance' })),
            allowance.symbol,
          )
        : copy.allowsAllTokens(subject, allowance.symbol);
    case 'collection':
      return copy.allowsCollection(subject, allowance.name);
    default:
      return copy.allowsUnknown;
  }
}

function CheckRow({
  mark,
  title,
  isLead,
  note,
  onPress,
}: {
  mark: ReactNode;
  title: string;
  isLead?: boolean;
  note?: string;
  onPress?: () => void;
}) {
  return (
    <XStack
      gap="$3"
      py="$4"
      alignItems="flex-start"
      role={onPress ? 'button' : undefined}
      cursor={onPress ? 'pointer' : undefined}
      pressStyle={onPress ? { opacity: 0.6 } : undefined}
      onPress={onPress}
    >
      <YStack
        pt="$0.5"
        w="$5"
        h="$5"
        alignItems="center"
        justifyContent="center"
      >
        {mark}
      </YStack>
      <YStack flex={1} minWidth={0} gap="$3">
        <XStack alignItems="center" gap="$3">
          <SizableText
            flex={1}
            minWidth={0}
            size={isLead ? '$bodyLgMedium' : '$bodyLg'}
          >
            {title}
          </SizableText>
          {onPress ? (
            <Icon
              name="ChevronRightSmallOutline"
              size="$5"
              color="$iconSubdued"
              mr="$-1.5"
            />
          ) : null}
        </XStack>
        {note ? (
          <YStack px="$3.5" py="$3" borderRadius="$3" bg="$bgStrong">
            <SizableText size="$bodyMd">{note}</SizableText>
          </YStack>
        ) : null}
      </YStack>
    </XStack>
  );
}

// An unfinished check's details, shown in place of the request: each check as it stands — one still running spins, and
// its result lands here when it finishes — and, under the first, what the request gives away. Nothing was found, so
// nothing is amber.
export function SignGuardIncompleteDetails({
  model,
  origin,
  allowance,
}: {
  model: Pick<ISecurityCheckViewModel, 'kind' | 'coverage'>;
  origin?: string;
  allowance?: ISignGuardAllowance;
}) {
  const openPrime = useOpenPrimeTransactionSecurity();
  const copy = SIGN_GUARD_PENDING_COPY;
  const stateOf = (source: 'site' | 'parser' | 'requestScan') =>
    model.coverage.find((item) => item.source === source)?.state;
  const spinner = <Spinner size="small" color="$iconSubdued" />;
  const host = hostOf(origin);
  const rows: Parameters<typeof CheckRow>[0][] = [];

  const site = stateOf('site');
  if (site === 'pending') {
    rows.push({ mark: spinner, title: copy.stillChecking(host), isLead: true });
  } else if (site === 'unknown') {
    rows.push({
      mark: <Icon name="QuestionmarkSolid" size="$5" color="$iconSubdued" />,
      title: copy.siteNotVerified(host),
    });
  } else if (site === 'completed') {
    rows.push({
      mark: <Icon name="CheckRadioSolid" size="$5" color="$iconSuccess" />,
      title: copy.noRiskOnSite(host),
    });
  }

  const scan = stateOf('requestScan');
  const parser = stateOf('parser');
  if (scan === 'pending') {
    rows.push({ mark: spinner, title: copy.stillCheckingPrime });
  } else if (parser === 'completed') {
    rows.push({
      mark: <Icon name="CheckRadioSolid" size="$5" color="$iconSuccess" />,
      title:
        model.kind === 'message'
          ? copy.noRiskInSignature
          : copy.noRiskInTransaction,
    });
  } else if (parser === 'unknown') {
    rows.push({
      mark: <Icon name="QuestionmarkSolid" size="$5" color="$iconSubdued" />,
      title: copy.cannotReadTransaction,
    });
  }
  if (scan === 'locked') {
    rows.push({
      mark: (
        <Icon
          name="CirclePlaceholderOnOutline"
          size="$5"
          color="$iconSubdued"
        />
      ),
      title: copy.primeAvailable,
      onPress: openPrime,
    });
  }

  if (allowance && rows.length) {
    rows[0] = { ...rows[0], note: allowanceSentence(allowance, model.kind) };
  }

  return (
    <YStack>
      {rows.map((row) => (
        <CheckRow key={row.title} {...row} />
      ))}
    </YStack>
  );
}
