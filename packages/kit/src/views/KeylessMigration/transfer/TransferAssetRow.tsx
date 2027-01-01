import {
  Checkbox,
  Icon,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  isMigrationSponsored,
  isMigrationSubmitted,
  migrationFeeRisk,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { positiveValue } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  type IMigrationStage,
  migrationCanCheck,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import { EKeylessMigrationItemStatus as Status } from '@onekeyhq/shared/types/keylessMigration';

import { MigrationGroupLine } from '../components/MigrationGroup';
import { getDisplayFeeQuote } from '../migrationPreview';

import {
  type ITransferAsset,
  amountForStage,
  compactTransferFiat,
  formatAssetEstimate,
  getApprovedFeeCapDisplay,
  shortTransferNumber,
  transferReason,
  transferReceipt,
} from './transferFacts';

import type { ITransferCopy } from './transferCopy';

const subtle = {
  color: '$textSubdued',
  size: '$bodyXs',
  numberOfLines: 1,
} as const;
function shorten(address: string, compact = false) {
  return accountUtils.shortenAddress({
    address,
    leadingLength: compact ? 4 : 6,
    trailingLength: compact ? 3 : 4,
    minLength: compact ? 7 : 10,
  });
}
export function TransferAddresses({
  item,
  compact,
}: {
  item: ITransferAsset;
  compact?: boolean;
}) {
  return (
    <XStack
      alignItems="center"
      maxWidth="100%"
      minWidth={0}
      gap="$1"
      flexShrink={1}
      opacity={0.86}
    >
      <SizableText {...subtle} ellipsizeMode="middle" flexShrink={1}>
        {shorten(item.sourceAddress, compact)}
      </SizableText>
      {item.sourceDeriveLabel ? (
        <SizableText
          {...subtle}
          fontSize={10}
          bg="$bgSubdued"
          px="$1"
          borderRadius="$1"
          flexShrink={1}
          maxWidth="36%"
        >
          {item.sourceDeriveLabel}
        </SizableText>
      ) : null}
      {item.targetAddress ? (
        <>
          <Icon name="ArrowRightOutline" color="$iconSubdued" size="$3.5" />
          <SizableText {...subtle} ellipsizeMode="middle" flexShrink={1}>
            {shorten(item.targetAddress, compact)}
          </SizableText>
        </>
      ) : null}
    </XStack>
  );
}

function reasonColor(reason: ReturnType<typeof transferReason>) {
  if (reason === 'failed' || reason === 'unsupported') return '$textCritical';
  if (reason === 'sponsored' || reason === 'submitted') return '$textSuccess';
  if (
    [
      'uneconomic',
      'unpriced',
      'estimateFailed',
      'insufficient',
      'low',
    ].includes(reason)
  )
    return '$textCaution';
  return '$textSubdued';
}
type IRowProps = {
  item: ITransferAsset;
  stage: IMigrationStage;
  copy: ITransferCopy;
  flat: boolean;
  last?: boolean;
  checked?: boolean;
  selectionLocked?: boolean;
  narrow?: boolean;
  onToggle?: () => void;
  onDetail?: () => void;
  hideIndicator?: boolean;
};

function FeeOrState({
  item,
  stage,
  copy,
  checked,
  onDetail,
  narrow,
}: IRowProps) {
  const reason = transferReason(item, stage);
  const receipt = transferReceipt(item, copy);
  const quoted = !receipt && (stage === 'ready' || stage === 'estimating');
  const quote = getDisplayFeeQuote(item);
  const sponsored = isMigrationSponsored(item);
  const failureReason =
    stage === 'result' && reason === 'failed'
      ? (item.previousFailure ?? item).failureReason
      : undefined;
  let label = reason === 'placeholder' ? `${copy.fee} --` : copy[reason];
  if (receipt) {
    label = `${copy.txid} ${receipt.txid ? shorten(receipt.txid, narrow) : receipt.value}`;
  } else if (failureReason) {
    label = copy.failureShort[failureReason];
  }
  const cap = quoted ? getApprovedFeeCapDisplay(item) : undefined;
  const showCap = !!checked && !!migrationFeeRisk(item);
  let capText: string | undefined;
  if (showCap && cap) {
    if (!cap.maxFiat) {
      const nativeAmount = shortTransferNumber(cap.maxNative);
      capText = copy.maxCapShort(
        `${nativeAmount} ${item.estimatedFeeSymbol ?? ''}`.trim(),
      );
    } else {
      capText = copy.maxCapShort(compactTransferFiat(cap.maxFiat));
    }
  }
  let feeParenText: string | undefined;
  if (quote.fiat) {
    const fiatText = compactTransferFiat(quote.fiat);
    feeParenText = capText ? ` (${fiatText} · ${capText})` : ` (${fiatText})`;
  } else if (capText) {
    feeParenText = ` (${capText})`;
  }
  const action =
    onDetail &&
    reason !== 'placeholder' &&
    stage !== 'estimating' &&
    stage !== 'executing' &&
    stage !== 'paused'
      ? onDetail
      : undefined;
  return (
    <XStack
      alignItems="center"
      gap="$0.5"
      justifyContent="flex-end"
      alignSelf="flex-end"
      maxWidth="100%"
      minWidth={action ? 44 : 0}
      testID={`migration-state-${item.id}`}
      role={action ? 'button' : undefined}
      accessibilityLabel={action ? `${item.symbol} · ${label}` : undefined}
      onPress={
        action
          ? (event) => {
              event.stopPropagation();
              action();
            }
          : undefined
      }
      collapsable={false}
      cursor={action ? 'pointer' : undefined}
      hoverStyle={action ? { opacity: 0.75 } : undefined}
      // The press target extends up into the value, never down into the next row.
      minHeight={action ? 44 : 18}
      mt={action ? -26 : 0}
      pt={action ? 26 : 0}
    >
      <XStack
        gap="$0.5"
        justifyContent="flex-end"
        flexWrap="wrap"
        alignItems="center"
        minWidth={0}
        flexShrink={1}
      >
        <SizableText
          {...subtle}
          textAlign="right"
          numberOfLines={receipt ? 2 : 1}
          color={
            item.status === Status.Signed ? '$textInfo' : reasonColor(reason)
          }
          fontSize={narrow ? 11 : 12}
          flexShrink={1}
        >
          {label}
        </SizableText>
        {quoted && quote.native !== undefined && !item.previousFailure ? (
          <SizableText
            {...subtle}
            textAlign="right"
            numberOfLines={2}
            color={sponsored ? '$textSubdued' : '$text'}
            fontSize={narrow ? 11 : 12}
            flexShrink={1}
            textDecorationLine={sponsored ? 'line-through' : 'none'}
          >
            {shortTransferNumber(quote.native)} {item.estimatedFeeSymbol}
            {feeParenText ? (
              <SizableText {...subtle} fontSize={narrow ? 10 : 12}>
                {feeParenText}
              </SizableText>
            ) : null}
          </SizableText>
        ) : null}
      </XStack>
      {action ? (
        <Icon size="$3" name="ChevronRightSmallOutline" color="$iconSubdued" />
      ) : null}
    </XStack>
  );
}

function StatusIcon({ item, stage }: Pick<IRowProps, 'item' | 'stage'>) {
  if (
    [
      Status.Signing,
      Status.Building,
      Status.Broadcasting,
      Status.Confirming,
    ].includes(item.status)
  )
    return <Spinner size="small" />;
  if (item.status === Status.Failed || item.status === Status.FeeEstimateFailed)
    return <Icon name="ErrorOutline" size="$4" color="$iconCritical" />;
  if (
    (stage === 'estimating' && item.estimatedFeeNative !== undefined) ||
    isMigrationSubmitted(item)
  )
    return <Icon name="CheckRadioSolid" size="$4" color="$iconSuccess" />;
  return <Icon name="ClockTimeHistoryOutline" size="$4" color="$iconSubdued" />;
}

export function TransferAssetRow(props: IRowProps) {
  const {
    item,
    stage,
    flat,
    last,
    narrow,
    checked,
    onToggle,
    onDetail,
    hideIndicator,
  } = props;
  const shown = amountForStage(item, stage);
  const displayValue = formatAssetEstimate(positiveValue(shown.fiatValue));
  const canCheck = migrationCanCheck(item, stage);
  const interactive = !!onToggle;
  const toggle = canCheck ? onToggle : onDetail;
  const press = interactive && !props.selectionLocked ? toggle : undefined;
  const dim = interactive && !checked;
  const color = dim ? '$textSubdued' : '$text';
  const stacked = narrow && flat;
  const groupedNarrow = narrow && !flat;
  const amountLine = (
    <XStack
      alignItems="baseline"
      justifyContent="flex-end"
      maxWidth="100%"
      flexShrink={1}
      minWidth={0}
      gap="$1"
    >
      <SizableText
        testID={`migration-amount-${item.id}`}
        numberOfLines={1}
        textAlign="right"
        flexShrink={1}
        size={narrow ? '$bodySmMedium' : '$bodyMdMedium'}
        color={color}
      >
        {shortTransferNumber(shown.balanceParsed)}
      </SizableText>
      <SizableText
        {...subtle}
        textAlign="right"
        numberOfLines={1}
        flexShrink={1}
      >
        {displayValue}
      </SizableText>
    </XStack>
  );
  const amount = (
    <YStack
      minWidth={0}
      maxWidth={stacked ? '100%' : '62%'}
      flexShrink={0}
      alignSelf={stacked ? 'flex-end' : 'center'}
      alignItems="flex-end"
    >
      {amountLine}
      <FeeOrState {...props} />
    </YStack>
  );
  return (
    <XStack
      position="relative"
      testID="preview-token-row"
      collapsable={false}
      alignItems={stacked ? 'flex-start' : 'center'}
      onPress={press}
      cursor={press ? 'pointer' : undefined}
      hoverStyle={press ? { bg: '$bgHover' } : undefined}
      pl={flat ? '$2' : '$5'}
      pr="$2"
      py={stacked ? '$0.5' : '$1'}
      gap={narrow ? '$1.5' : '$2'}
      minHeight={48}
      borderRadius="$2"
    >
      {!flat ? <MigrationGroupLine last={!!last} /> : null}
      {hideIndicator ? null : (
        <Stack
          width={18}
          height={stacked ? '$8' : undefined}
          alignItems="center"
          justifyContent="center"
        >
          {interactive ? (
            <Checkbox
              testID={`migration-check-${item.id}`}
              value={!!checked && canCheck}
              opacity={canCheck ? 1 : 0.45}
              accessibilityLabel={item.symbol}
              shouldStopPropagation
              disabled={props.selectionLocked}
              onChange={press}
            />
          ) : (
            <StatusIcon item={item} stage={stage} />
          )}
        </Stack>
      )}
      <Token
        tokenImageUri={
          item.logoURI || (item.isNative ? item.networkLogoURI : undefined)
        }
        networkImageUri={item.networkLogoURI}
        symbol={item.symbol}
        size="md"
      />
      <YStack flex={1} flexBasis={0} minWidth={0} alignItems="flex-start">
        <XStack
          alignItems="center"
          gap="$1"
          minWidth={0}
          maxWidth="100%"
          justifyContent={groupedNarrow ? 'space-between' : 'flex-start'}
          alignSelf="stretch"
        >
          <SizableText
            color={color}
            numberOfLines={1}
            flexShrink={0}
            maxWidth={flat ? '50%' : '35%'}
            size="$headingSm"
            lineHeight={16}
          >
            {item.symbol}
          </SizableText>
          {flat ? (
            <SizableText
              size="$bodyXs"
              color="$textSubdued"
              flexShrink={1}
              numberOfLines={1}
            >
              · {item.sourceAccountName}
            </SizableText>
          ) : null}
          {groupedNarrow ? amountLine : null}
        </XStack>
        {groupedNarrow ? <FeeOrState {...props} /> : null}
        {flat ? <TransferAddresses item={item} /> : null}
        {stacked ? amount : null}
      </YStack>
      {narrow ? null : amount}
    </XStack>
  );
}
