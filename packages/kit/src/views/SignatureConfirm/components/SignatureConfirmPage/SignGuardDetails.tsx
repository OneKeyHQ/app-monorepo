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

import { SignatureConfirmTestIDs } from '../../testIDs';
import { useOpenPrimeTransactionSecurity } from '../SecurityCheckCard/SecurityCheckCard';
import {
  PERMIT_FINDING_ID,
  SITE_UNKNOWN_FINDING_ID,
} from '../SecurityCheckCard/securityCheckModel';
import { TransactionSecurityFeatureList } from '../SecurityCheckCard/TransactionSecurityDetails';

import { getSignatureConfirmPressProps } from './SignatureConfirmRow';
import { AddressText, SignatureConfirmTags } from './SignatureConfirmValues';
import { ADDRESS_RISK_FINDING_ID } from './signGuardFinding';
import { SignGuardHoldButton } from './SignGuardHoldButton';

import type {
  ISignGuardAllowance,
  ISignGuardFinding,
  ISignGuardGoAhead,
} from './signGuardFinding';
import type { ISignatureConfirmAddressRisk } from '../../pageModel/signatureConfirmPageModel';
import type {
  ISecurityCheckFinding,
  ISecurityCheckViewModel,
} from '../SecurityCheckCard/securityCheckModel';
import type { IntlShape } from 'react-intl';

const DOT: Record<
  ISecurityCheckFinding['status'],
  { name: IKeyOfIcons; color: IIconProps['color'] }
> = {
  critical: { name: 'XCircleSolid', color: '$iconCritical' },
  warning: { name: 'ErrorSolid', color: '$iconCaution' },
  unknown: { name: 'QuestionmarkSolid', color: '$iconSubdued' },
  info: { name: 'InfoCircleSolid', color: '$iconSubdued' },
};

// One check, titled by its result; a finding's reason follows in a card on its alert surface. A flagged address is its
// own evidence: the card shows the address and its other tags.
function Check({
  finding,
  addressRisk,
  host,
  pageReason,
}: {
  finding: ISecurityCheckFinding;
  addressRisk?: ISignatureConfirmAddressRisk;
  host?: string;
  // What the page itself can say the finding means, in place of its general reason.
  pageReason?: string;
}) {
  const intl = useIntl();
  const dot = DOT[finding.status];
  // A site that isn't verified is named, in the words the check rows use for it.
  const title =
    finding.id === SITE_UNKNOWN_FINDING_ID && host
      ? intl.formatMessage(
          { id: ETranslations.sign_guard_site_not_verified__title },
          { host },
        )
      : finding.title;
  const isFinding =
    finding.status === 'critical' || finding.status === 'warning';
  // A site's reason is the server's own sentence; its heading would only repeat the finding's title.
  const reason =
    pageReason ||
    finding.description ||
    (finding.action?.type === 'site'
      ? finding.action.urlSecurityInfo.detail?.content
      : undefined);
  return (
    <XStack gap="$3" py="$4" alignItems="flex-start">
      <YStack pt="$0.5">
        <Icon name={dot.name} size="$5" color={dot.color} />
      </YStack>
      <YStack flex={1} minWidth={0} gap="$3">
        <SizableText size={isFinding ? '$bodyLgMedium' : '$bodyLg'}>
          {title}
        </SizableText>
        {reason ? (
          <YStack
            px="$3.5"
            py="$3"
            borderRadius="$3"
            bg={finding.status === 'critical' ? '$bgCritical' : '$bgStrong'}
          >
            <SizableText size="$bodyMd">{reason}</SizableText>
          </YStack>
        ) : null}
        {finding.id === ADDRESS_RISK_FINDING_ID && addressRisk ? (
          <YStack px="$3.5" py="$3" borderRadius="$3" bg="$bgStrong" gap="$2">
            <AddressText
              address={addressRisk.address}
              align="left"
              size="$bodyLg"
            />
            <SignatureConfirmTags tags={addressRisk.tags} align="flex-start" />
          </YStack>
        ) : null}
        {finding.action?.type === 'transactionSecurity' ? (
          <TransactionSecurityFeatureList result={finding.action.result} />
        ) : null}
      </YStack>
    </XStack>
  );
}

// The checks start 8 under the header and give back 8 of the last one's padding to what follows, as the board draws them.
const CHECKS_SPACING = { pt: '$2', mb: '$-2' } as const;

// SignGuard's details, shown in place of the request: what was found, then the other checks as they stand. A malicious
// finding ends with the statement and, right under it, the hold it unlocks.
export function SignGuardDetails({
  finding,
  model,
  origin,
  addressRisk,
  allowance,
  goAhead,
  isStatementTicked,
  onStatementChange,
  goAheadSlotRef,
}: {
  finding: ISignGuardFinding;
  model: Pick<ISecurityCheckViewModel, 'kind' | 'coverage'>;
  origin?: string;
  addressRisk?: ISignatureConfirmAddressRisk;
  // What the request hands over; a Permit's finding says it instead of its general warning (S2.19).
  allowance?: ISignGuardAllowance;
  // On a phone, the hold past a malicious site, under the statement.
  goAhead?: ISignGuardGoAhead;
  isStatementTicked: boolean;
  onStatementChange: (ticked: boolean) => void;
  // With a mouse and a keyboard, the way ahead follows the statement here instead of sitting over Reject.
  goAheadSlotRef?: (slot: TamaguiElement | null) => void;
}) {
  const intl = useIntl();
  const rows = useCheckRows({ model, origin, findings: finding.findings });
  const host = hostOf(origin);
  const permitReason = allowance
    ? allowanceSentence(intl, allowance, model.kind)
    : undefined;
  return (
    <YStack>
      <YStack {...CHECKS_SPACING}>
        {finding.findings.map((item) => (
          <Check
            key={item.id}
            finding={item}
            addressRisk={addressRisk}
            host={host}
            pageReason={
              item.id === PERMIT_FINDING_ID ? permitReason : undefined
            }
          />
        ))}
        {rows.map((row) => (
          <CheckRow key={row.title} {...row} />
        ))}
      </YStack>
      {finding.kind === 'critical' ? (
        <YStack mt="$5" mx="$-3">
          {/* The statement reads as body copy under the checks; its row, padding included, takes the tap. */}
          <Checkbox
            testID={SignatureConfirmTestIDs.SignGuardStatementCheckbox}
            value={isStatementTicked}
            onChange={(checked) => onStatementChange(Boolean(checked))}
            label={intl.formatMessage({
              id: ETranslations.wallet_i_understand_risks_and_proceed,
            })}
            my="$0"
            containerProps={{ px: '$3', py: '$2.5' }}
            labelContainerProps={{ pl: '$2.5' }}
            labelProps={{ variant: '$bodyMd' }}
          />
        </YStack>
      ) : null}
      {finding.kind === 'critical' && goAhead ? (
        <YStack mt="$3">
          <SignGuardHoldButton
            tone="critical"
            holdMs={goAhead.holdMs}
            disabled={!isStatementTicked || goAhead.isBlocked}
            waitsForStatement={!isStatementTicked && !goAhead.isBlocked}
            reason={goAhead.reason}
            onHeld={goAhead.onHeld}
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
  intl: IntlShape,
  allowance: ISignGuardAllowance,
  kind: ISecurityCheckViewModel['kind'],
) {
  const isSignature = kind === 'message';
  switch (allowance.kind) {
    case 'tokens': {
      // Chinese and Japanese list with 、 and run sentences together; the others use commas and spaces.
      const isCjk = /^(zh|ja)/.test(intl.locale);
      const sentences: string[] = [];
      // Every token it lets them spend any amount of, in one sentence; each capped one in its own, with its most.
      const anyAmount = allowance.tokens.filter((token) => !token.amount);
      if (anyAmount.length) {
        sentences.push(
          intl.formatMessage(
            {
              id: isSignature
                ? ETranslations.sign_guard_signature_allows_any_amount__desc
                : ETranslations.sign_guard_transaction_allows_any_amount__desc,
            },
            {
              symbol: anyAmount
                .map((token) => token.symbol)
                .join(isCjk ? '、' : ', '),
            },
          ),
        );
      }
      for (const token of allowance.tokens) {
        if (token.amount) {
          sentences.push(
            intl.formatMessage(
              {
                id: isSignature
                  ? ETranslations.sign_guard_signature_allows_tokens__desc
                  : ETranslations.sign_guard_transaction_allows_tokens__desc,
              },
              {
                amount: String(
                  numberFormat(token.amount, { formatter: 'balance' }),
                ),
                symbol: token.symbol,
              },
            ),
          );
        }
      }
      return sentences.join(isCjk ? '' : ' ');
    }
    case 'collection':
      return intl.formatMessage(
        {
          id: isSignature
            ? ETranslations.sign_guard_signature_allows_collection__desc
            : ETranslations.sign_guard_transaction_allows_collection__desc,
        },
        { name: allowance.name },
      );
    default:
      // Only a transaction can be unreadable, so this sentence has no signature form.
      return intl.formatMessage({
        id: ETranslations.sign_guard_cannot_read_what_transaction_does__desc,
      });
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
      {...(onPress
        ? {
            ...getSignatureConfirmPressProps(onPress),
            mx: '$-2',
            px: '$2',
            borderRadius: '$2',
          }
        : null)}
    >
      {/* The mark sits 2 below the row's top, like a finding's, centred on the title's first line. */}
      <YStack pt="$0.5">
        <YStack w="$5" h="$5" alignItems="center" justifyContent="center">
          {mark}
        </YStack>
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

// Each check as it stands: one still running spins, and its result lands here when it finishes. A check whose finding
// the details already list is left out.
function useCheckRows({
  model,
  origin,
  findings,
}: {
  model: Pick<ISecurityCheckViewModel, 'kind' | 'coverage'>;
  origin?: string;
  findings?: ISecurityCheckFinding[];
}) {
  const intl = useIntl();
  const openPrime = useOpenPrimeTransactionSecurity();
  const stateOf = (source: 'site' | 'parser' | 'requestScan') =>
    model.coverage.find((item) => item.source === source)?.state;
  const isFound = (category: ISecurityCheckFinding['category']) =>
    Boolean(findings?.some((finding) => finding.category === category));
  const spinner = <Spinner size="small" color="$iconSubdued" />;
  const host = hostOf(origin);
  const isSignature = model.kind === 'message';
  const rows: Parameters<typeof CheckRow>[0][] = [];

  const site = isFound('site') ? undefined : stateOf('site');
  if (site === 'pending') {
    rows.push({
      mark: spinner,
      title: intl.formatMessage(
        { id: ETranslations.sign_guard_still_checking_site__title },
        { host },
      ),
      isLead: true,
    });
  } else if (site === 'unknown') {
    rows.push({
      mark: <Icon name="QuestionmarkSolid" size="$5" color="$iconSubdued" />,
      title: intl.formatMessage(
        { id: ETranslations.sign_guard_site_not_verified__title },
        { host },
      ),
    });
  } else if (site === 'completed') {
    rows.push({
      mark: <Icon name="CheckRadioSolid" size="$5" color="$iconSuccess" />,
      title: intl.formatMessage(
        { id: ETranslations.sign_guard_no_risk_on_site__title },
        { host },
      ),
    });
  }

  const scan = stateOf('requestScan');
  const parser = isFound('operation') ? undefined : stateOf('parser');
  if (scan === 'pending') {
    rows.push({
      mark: spinner,
      title: intl.formatMessage({
        id: ETranslations.sign_guard_still_running_prime_check__title,
      }),
    });
  } else if (parser === 'completed') {
    rows.push({
      mark: <Icon name="CheckRadioSolid" size="$5" color="$iconSuccess" />,
      title: intl.formatMessage({
        id: isSignature
          ? ETranslations.sign_guard_no_risk_in_signature__title
          : ETranslations.sign_guard_no_risk_in_transaction__title,
      }),
    });
  } else if (parser === 'unknown') {
    rows.push({
      mark: <Icon name="QuestionmarkSolid" size="$5" color="$iconSubdued" />,
      title: intl.formatMessage({
        id: isSignature
          ? ETranslations.sign_guard_cannot_read_signature__title
          : ETranslations.sign_guard_cannot_read_transaction__title,
      }),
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
      title: intl.formatMessage({
        id: ETranslations.sign_guard_extra_check_with_prime__title,
      }),
      onPress: openPrime,
    });
  }

  return rows;
}

// An unfinished check's details, shown in place of the request: each check as it stands and, under the first, what the
// request gives away. Nothing was found, so nothing is amber.
export function SignGuardIncompleteDetails({
  model,
  origin,
  allowance,
}: {
  model: Pick<ISecurityCheckViewModel, 'kind' | 'coverage'>;
  origin?: string;
  allowance?: ISignGuardAllowance;
}) {
  const intl = useIntl();
  const rows = useCheckRows({ model, origin });
  // What the request allows reads under the first check, which then leads.
  if (allowance && rows.length) {
    rows[0] = {
      ...rows[0],
      isLead: true,
      note: allowanceSentence(intl, allowance, model.kind),
    };
  }

  return (
    <YStack {...CHECKS_SPACING}>
      {rows.map((row) => (
        <CheckRow key={row.title} {...row} />
      ))}
    </YStack>
  );
}
