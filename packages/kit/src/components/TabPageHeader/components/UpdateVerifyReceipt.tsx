import { useIntl } from 'react-intl';

import type { IIconProps } from '@onekeyhq/components';
import {
  Divider,
  Icon,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { EAppUpdateStatus } from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EUpdateErrorCode,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import type { IUpdateProgressUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';

type IReceiptState = 'pending' | 'processing' | 'done' | 'failed';
type IReceiptStep =
  | 'none'
  | 'download'
  | 'verifyASC'
  | 'verifyPackage'
  | 'install';

const RECEIPT_STEPS: ReadonlySet<string> = new Set<IReceiptStep>([
  'download',
  'verifyASC',
  'verifyPackage',
  'install',
]);

function toReceiptStep(step?: string): IReceiptStep {
  return step && RECEIPT_STEPS.has(step) ? (step as IReceiptStep) : 'none';
}

function ReceiptRow({
  label,
  result,
  state,
  reducedMotion,
}: {
  label: string;
  result?: string;
  state: IReceiptState;
  reducedMotion: boolean;
}) {
  const intl = useIntl();
  const statusLabel = intl.formatMessage({
    id: {
      pending: ETranslations.global_pending,
      processing: ETranslations.global_processing,
      done: ETranslations.global_done,
      failed: ETranslations.global_failed,
    }[state],
  });
  let iconName: IIconProps['name'] = 'CirclePlaceholderOnOutline';
  let iconColor: IIconProps['color'] = '$iconDisabled';
  if (state === 'done') {
    iconName = 'CheckRadioSolid';
    iconColor = '$iconSuccess';
  } else if (state === 'failed') {
    iconName = 'XCircleSolid';
    iconColor = '$iconCritical';
  }
  return (
    <XStack py="$3" alignItems="center" gap="$3">
      <SizableText
        size="$bodyMd"
        flex={1}
        color={state === 'pending' ? '$textDisabled' : '$textSubdued'}
      >
        {label}
      </SizableText>
      {result ? (
        <SizableText
          size="$bodyMd"
          color={state === 'failed' ? '$textCritical' : '$text'}
          textAlign="right"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {result}
        </SizableText>
      ) : null}
      <XStack
        width={20}
        height={20}
        alignItems="center"
        justifyContent="center"
        role="img"
        aria-label={statusLabel}
      >
        {state === 'processing' && !reducedMotion ? (
          <Spinner size="small" color="$iconSubdued" />
        ) : (
          <Icon name={iconName} size="$4" color={iconColor} />
        )}
      </XStack>
    </XStack>
  );
}

export function UpdateVerifyReceipt({
  data,
  progress,
  reducedMotion,
}: {
  data: IAppUpdateInfo;
  progress: Pick<IUpdateProgressUpdate, 'percent' | 'total' | 'transferred'>;
  reducedMotion: boolean;
}) {
  const intl = useIntl();
  const status = data.status;
  const baseFacts = {
    status,
    code: data.updateError?.code ?? EUpdateErrorCode.unknown,
    step: toReceiptStep(data.updateError?.step),
    retrying:
      !data.downloadRetryExhausted &&
      !!data.updateError &&
      isRetryableUpdateError(data.updateError),
  };
  const formatMb = (bytes: number) =>
    bytes > 0 ? Math.round(bytes / (1024 * 1024)) : undefined;
  const downloadedMb = Math.round(progress.transferred / (1024 * 1024));
  const pausedLabel =
    status === EAppUpdateStatus.downloadPackageFailed
      ? intl.formatMessage({
          id: ETranslations.app_update_download_paused__msg,
        })
      : undefined;

  const downloadRow = Machine.flow(
    'VerifyReceipt',
    { ...baseFacts, row: 'download' },
    {
      pending: (): { state: IReceiptState; result?: string } => ({
        state: 'pending',
        result: pausedLabel,
      }),
      processing: (): { state: IReceiptState; result?: string } => {
        const totalMb = formatMb(progress.total);
        return {
          state: 'processing',
          result:
            pausedLabel ??
            (totalMb === undefined
              ? intl.formatNumber(progress.percent / 100, { style: 'percent' })
              : `${intl.formatNumber(downloadedMb)}/${intl.formatNumber(totalMb)} MB`),
        };
      },
      done: (): { state: IReceiptState; result?: string } => {
        const totalBytes =
          progress.total > 0 ? progress.total : (data.fileSize ?? 0);
        const totalMb = formatMb(totalBytes);
        return {
          state: 'done',
          result:
            pausedLabel ??
            (totalMb !== undefined
              ? `${intl.formatNumber(totalMb)} MB`
              : undefined),
        };
      },
      failed: (): { state: IReceiptState; result?: string } => ({
        state: 'failed',
        result: pausedLabel,
      }),
    },
  );
  const signatureRow = Machine.flow(
    'VerifyReceipt',
    { ...baseFacts, row: 'signature' },
    {
      pending: (): { state: IReceiptState; result?: string } => ({
        state: 'pending',
      }),
      processing: (): { state: IReceiptState; result?: string } => ({
        state: 'processing',
      }),
      done: (): { state: IReceiptState; result?: string } => ({
        state: 'done',
        result: 'OneKey',
      }),
      failed: (): { state: IReceiptState; result?: string } => ({
        state: 'failed',
        result: intl.formatMessage({ id: ETranslations.global_unknown }),
      }),
    },
  );
  const contentRow = Machine.flow(
    'VerifyReceipt',
    { ...baseFacts, row: 'content' },
    {
      pending: (): { state: IReceiptState; result?: string } => ({
        state: 'pending',
      }),
      processing: (): { state: IReceiptState; result?: string } => ({
        state: 'processing',
      }),
      done: (): { state: IReceiptState; result?: string } => ({
        state: 'done',
        result: intl.formatMessage({
          id: ETranslations.app_update_contents_unchanged__msg,
        }),
      }),
      failed: (): { state: IReceiptState; result?: string } => ({
        state: 'failed',
        result: intl.formatMessage({
          id: ETranslations.app_update_contents_changed__msg,
        }),
      }),
    },
  );
  return (
    <YStack>
      <ReceiptRow
        label={intl.formatMessage({ id: ETranslations.global_download })}
        state={downloadRow.state}
        result={downloadRow.result}
        reducedMotion={reducedMotion}
      />
      <Divider />
      <ReceiptRow
        label={intl.formatMessage({
          id: ETranslations.app_update_signed_by__title,
        })}
        state={signatureRow.state}
        result={signatureRow.result}
        reducedMotion={reducedMotion}
      />
      <Divider />
      <ReceiptRow
        label={intl.formatMessage({
          id: ETranslations.app_update_contents__title,
        })}
        state={contentRow.state}
        result={contentRow.result}
        reducedMotion={reducedMotion}
      />
    </YStack>
  );
}
