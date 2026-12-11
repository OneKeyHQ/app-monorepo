// cspell:ignore goplus
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  NATIVE_HIT_SLOP,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETranslationsMock } from '@onekeyhq/shared/src/locale/enum/translationsMock';
import { sortTransactionSecurityFeatures } from '@onekeyhq/shared/src/utils/transactionSecurityUtils';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';
import type { IHostSecurity } from '@onekeyhq/shared/types/discovery';
import type { ITransactionSecurityCheckResult } from '@onekeyhq/shared/types/transactionSecurity';

import {
  CONFIRM_HAIRLINE,
  CONFIRM_WIDE_LINE,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import {
  SignatureConfirmLabelColumn,
  SignatureConfirmRow,
  SignatureConfirmValueText,
  getSignatureConfirmPressProps,
} from './SignatureConfirmRow';
import { AddressText } from './SignatureConfirmValues';
import { SIGN_GUARD_MARK } from './signGuardFindings';

import type {
  ISignGuardLine,
  ISignGuardTone,
  ISignGuardVerdict,
} from './signGuardVerdict';
import type { IntlShape } from 'react-intl';

const { High, Medium, Security, Unknown } = EHostSecurityLevel;

const SITE_LINE_IDS = new Set(['site-high', 'site-medium']);
const CHECK_FAILED_LINE_ID = 'tx-security-check-failed';

// ---------- The card's lines ----------

type ILineActions = {
  onOpen: (id: string) => void;
  canOpen: (id: string) => boolean;
  onRetry?: () => void;
  isRetrying: boolean;
};

// A finding on the card: one with more behind it ends in › and opens it; a Prime check that failed ends in Retry.
function FindingLine({
  line,
  actions,
}: {
  line: ISignGuardLine;
  actions: ILineActions;
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const mark = SIGN_GUARD_MARK[line.tone];
  const canRetry = line.id === CHECK_FAILED_LINE_ID && Boolean(actions.onRetry);
  const canOpen = !canRetry && actions.canOpen(line.id);
  const retryLabel = intl.formatMessage({ id: ETranslations.global_retry });
  let end: ReactNode = null;
  if (canRetry) {
    end = (
      <Button
        testID="sign-guard-retry"
        size="small"
        variant="secondary"
        my={-4}
        hitSlop={NATIVE_HIT_SLOP}
        childrenAsText={false}
        disabled={actions.isRetrying}
        opacity={1}
        aria-label={retryLabel}
        aria-busy={actions.isRetrying}
        onPress={actions.onRetry}
      >
        {/* The spinner takes the word's place, so the pill keeps its width. */}
        <SizableText size="$bodyMdMedium" opacity={actions.isRetrying ? 0 : 1}>
          {retryLabel}
        </SizableText>
        {actions.isRetrying ? (
          <YStack
            position="absolute"
            inset={0}
            alignItems="center"
            justifyContent="center"
          >
            <Spinner size="small" />
          </YStack>
        ) : null}
      </Button>
    );
  } else if (canOpen) {
    end = (
      <Icon
        name="ChevronRightSmallOutline"
        size="$5"
        color="$iconSubdued"
        mr="$-1"
      />
    );
  }
  return (
    <XStack
      gap="$2"
      alignItems="flex-start"
      {...(canOpen
        ? {
            ...getSignatureConfirmPressProps(() => actions.onOpen(line.id)),
            // Its hover stays 8 inside the card, all round.
            m: -4,
            p: 4,
            borderRadius: isWide ? 8 : 20,
          }
        : null)}
    >
      <Icon name={mark.icon} size="$5" color={mark.iconColor} />
      <YStack flex={1} minWidth={0} gap="$0.5">
        <XStack gap="$2" alignItems={canRetry ? 'center' : 'flex-start'}>
          <SizableText
            flex={1}
            minWidth={0}
            size="$bodyMdMedium"
            color={line.tone === 'critical' ? '$textCritical' : '$text'}
          >
            {line.title}
          </SizableText>
          {end}
        </XStack>
        {line.reason ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {line.reason}
          </SizableText>
        ) : null}
      </YStack>
    </XStack>
  );
}

// ---------- The page a line opens ----------

const SOURCE_NAMES: Record<string, string> = {
  'scam-sniffer': 'Scam Sniffer',
  goplus: 'GoPlus',
  blockaid: 'Blockaid',
};

export function getSignGuardSourceName(name: string) {
  return (
    SOURCE_NAMES[name] ??
    name
      .split(/[-_ ]/)
      .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
      .join(' ')
  );
}

// Each service's own answer, worst first. The page's mark is its title's alone, so the answers speak in words and color.
const SOURCE_VERDICT: Record<
  EHostSecurityLevel,
  { weight: number; color: ISizableTextProps['color'] }
> = {
  [High]: { weight: 3, color: '$textCritical' },
  [Medium]: { weight: 2, color: '$textCaution' },
  [Security]: { weight: 1, color: '$text' },
  [Unknown]: { weight: 0, color: '$textSubdued' },
};

function getSourceVerdictText(intl: IntlShape, level: EHostSecurityLevel) {
  switch (level) {
    case High:
      return intl.formatMessage({ id: ETranslations.global_malicious });
    case Medium:
      return intl.formatMessage({
        id: ETranslationsMock.sign_guard_source_suspicious,
        defaultMessage: ETranslationsMock.sign_guard_source_suspicious,
      });
    case Security:
      return intl.formatMessage({
        id: ETranslationsMock.sign_guard_source_no_risk_found,
        defaultMessage: ETranslationsMock.sign_guard_source_no_risk_found,
      });
    default:
      return intl.formatMessage({
        id: ETranslationsMock.sign_guard_source_no_record,
        defaultMessage: ETranslationsMock.sign_guard_source_no_record,
      });
  }
}

export function sortSignGuardSources(sources: IHostSecurity['checkSources']) {
  return sources.toSorted(
    (a, b) =>
      (SOURCE_VERDICT[b.riskLevel]?.weight ?? 0) -
      (SOURCE_VERDICT[a.riskLevel]?.weight ?? 0),
  );
}

const FEATURE_TONE: Record<EHostSecurityLevel, ISignGuardTone> = {
  [High]: 'critical',
  [Medium]: 'caution',
  [Security]: 'neutral',
  [Unknown]: 'neutral',
};

function Rule() {
  const isWide = useIsConfirmWide();
  return <YStack {...(isWide ? CONFIRM_WIDE_LINE : CONFIRM_HAIRLINE)} />;
}

// What the card said, in full: with several findings, the card gives only the worst one's reason.
function Head({
  tone,
  title,
  reason,
}: {
  tone: ISignGuardTone;
  title: string;
  reason?: string;
}) {
  const mark = SIGN_GUARD_MARK[tone];
  return (
    <XStack gap="$2" alignItems="flex-start">
      <YStack pt="$0.5">
        <Icon name={mark.icon} size="$5" color={mark.iconColor} />
      </YStack>
      <YStack flex={1} minWidth={0} gap="$1">
        <SizableText
          size="$bodyLgMedium"
          color={tone === 'critical' ? '$textCritical' : '$text'}
        >
          {title}
        </SizableText>
        {reason ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {reason}
          </SizableText>
        ) : null}
      </YStack>
    </XStack>
  );
}

// Who said so, the ones that flagged the site first.
function SiteDetails({
  info,
  line,
}: {
  info: IHostSecurity;
  line: ISignGuardLine | undefined;
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const sources = sortSignGuardSources(info.checkSources);
  return (
    <YStack gap="$4" pt="$4" testID="sign-guard-site-details">
      <Head
        tone={line?.tone ?? 'critical'}
        title={line?.title ?? ''}
        reason={info.detail?.content}
      />
      <Rule />
      <SignatureConfirmLabelColumn isEnabled={isWide}>
        <YStack my="$-3">
          {sources.map(({ name, riskLevel }) => (
            <SignatureConfirmRow
              key={name}
              label={getSignGuardSourceName(name)}
            >
              <SignatureConfirmValueText
                color={
                  (SOURCE_VERDICT[riskLevel] ?? SOURCE_VERDICT[Unknown]).color
                }
              >
                {getSourceVerdictText(intl, riskLevel)}
              </SignatureConfirmValueText>
            </SignatureConfirmRow>
          ))}
        </YStack>
      </SignatureConfirmLabelColumn>
    </YStack>
  );
}

// What Prime's check found in the transaction, item by item.
function PrimeDetails({
  result,
  line,
}: {
  result: ITransactionSecurityCheckResult;
  line: ISignGuardLine | undefined;
}) {
  const features = sortTransactionSecurityFeatures(result.detail.features);
  return (
    <YStack gap="$4" pt="$4" testID="sign-guard-prime-details">
      <Head
        tone={line?.tone ?? 'critical'}
        title={line?.title ?? ''}
        reason={result.detail.content}
      />
      <Rule />
      <YStack gap="$4">
        {features.map((feature, index) => {
          const mark =
            SIGN_GUARD_MARK[FEATURE_TONE[feature.level] ?? 'neutral'];
          return (
            <XStack
              key={`${feature.code}-${index}`}
              gap="$2"
              alignItems="flex-start"
            >
              <Icon name={mark.icon} size="$5" color={mark.iconColor} />
              <YStack flex={1} minWidth={0} gap="$0.5">
                <SizableText size="$bodyMdMedium">{feature.title}</SizableText>
                {feature.content ? (
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {feature.content}
                  </SizableText>
                ) : null}
                {feature.address ? (
                  <AddressText address={feature.address} align="left" />
                ) : null}
              </YStack>
            </XStack>
          );
        })}
      </YStack>
    </YStack>
  );
}

// ---------- The request's page ----------

// A finding opens in place of the request: a flagged site's line with each service's answer (when one of them flagged
// it; a level no service stands behind, as a WalletConnect peer's, has nothing more to show), and Prime's line with what
// it found. A Prime check that failed runs again from its line.
export function useSignGuardFindingDetails({
  host,
  verdict,
  urlSecurityInfo,
  transactionSecurityInfo,
  onRetry,
  isRetrying,
}: {
  host: string;
  verdict: ISignGuardVerdict | undefined;
  urlSecurityInfo: IHostSecurity | undefined;
  transactionSecurityInfo: ITransactionSecurityCheckResult | undefined;
  onRetry: (() => void) | undefined;
  isRetrying: boolean;
}) {
  const intl = useIntl();
  const [openId, setOpenId] = useState<string>();
  const close = useCallback(() => setOpenId(undefined), []);
  const lines = verdict?.lines;
  const hasSources = Boolean(
    urlSecurityInfo?.checkSources?.some(
      ({ riskLevel }) => riskLevel === High || riskLevel === Medium,
    ),
  );
  const hasFeatures = Boolean(transactionSecurityInfo?.detail.features.length);
  const primeId = transactionSecurityInfo
    ? `tx-security-${transactionSecurityInfo.detail.code}`
    : undefined;
  const canOpen = useCallback(
    (id: string) =>
      (SITE_LINE_IDS.has(id) && hasSources) || (id === primeId && hasFeatures),
    [hasFeatures, hasSources, primeId],
  );
  const actions = useMemo<ILineActions>(
    () => ({ onOpen: setOpenId, canOpen, onRetry, isRetrying }),
    [canOpen, isRetrying, onRetry],
  );
  const renderLines = useCallback(
    (shown: ISignGuardLine[]) =>
      shown.map((item) => (
        <FindingLine key={item.id} line={item} actions={actions} />
      )),
    [actions],
  );
  const line = lines?.find(({ id }) => id === openId);
  let page: ReactNode = null;
  let title = '';
  if (openId && SITE_LINE_IDS.has(openId) && urlSecurityInfo && hasSources) {
    title = host;
    page = <SiteDetails info={urlSecurityInfo} line={line} />;
  } else if (
    openId &&
    openId === primeId &&
    transactionSecurityInfo &&
    hasFeatures
  ) {
    title = intl.formatMessage({
      id: ETranslations.prime_feature_transaction_security_check__title,
    });
    page = <PrimeDetails result={transactionSecurityInfo} line={line} />;
  }
  const isOpen = Boolean(page);
  return {
    renderLines,
    isOpen,
    page,
    pushedPage: isOpen ? { title, onBack: close } : undefined,
  };
}
