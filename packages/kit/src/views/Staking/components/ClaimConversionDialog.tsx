import { Dialog, Spinner, YStack } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IEarnServerClaimRequest } from '@onekeyhq/shared/types/staking';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import type { IntlShape } from 'react-intl';

/**
 * The conversion that follows a claim (OK-61790, Unitas): a claim on the USDT
 * vault pays USDu, and the server converts it back to USDT without anything
 * to sign. Figma "Unitas USDT claim and convert", 31083-28765.
 *
 * The claim has already been sent when this dialog opens. Both a first
 * conversion and a retry show the same wait. Closing the dialog only
 * dismisses the UI wait. Background polling still publishes
 * settlement so the position refreshes, without prompting again. Left open, it ends in a result:
 * success, a confirmed failure that offers another try, or a notice about
 * an outstanding order or an unconfirmed submission.
 */

type IAttemptResult =
  | { kind: 'success'; amount?: string }
  | { kind: 'failed'; message?: string }
  | { kind: 'unconfirmed' }
  | { kind: 'timeout' }
  | { kind: 'dismissed' };

export type IClaimConversionOutcome = IAttemptResult['kind'];

export type IClaimConversionParams = {
  intl: IntlShape;
  isCurrent: () => boolean;
  /** the claim, asked for with the identity of the server-executed step */
  request: IEarnServerClaimRequest;
  /** the token the conversion pays out (USDT) */
  symbol: string;
  /** what the success line names when the order does not say */
  amount: string;
};

/** One wait under the progress dialog, until it settles or the user closes it. */
async function runAttempt({
  intl,
  request,
  symbol,
}: Omit<
  IClaimConversionParams,
  'amount' | 'isCurrent'
>): Promise<IAttemptResult> {
  let onDismissed: () => void = () => {};
  const dismissed = new Promise<void>((resolve) => {
    onDismissed = resolve;
  });
  const dialog = Dialog.show({
    title: intl.formatMessage(
      { id: ETranslations.earn_convert_in_progress__title },
      { symbol },
    ),
    showExitButton: true,
    dismissOnOverlayPress: false,
    disableDrag: true,
    showFooter: false,
    renderContent: (
      <YStack ai="center" py="$5">
        <Spinner size="large" />
      </YStack>
    ),
    onClose: () => onDismissed(),
  });

  const wait = async (): Promise<IAttemptResult> => {
    // Right after a claim the server has nothing to convert until the claim
    // is mined; the request retries until then.
    const accepted =
      await backgroundApiProxy.serviceStaking.requestServerExecutedClaim(
        request,
      );
    if (accepted.status === 'rejected') {
      return { kind: 'failed', message: accepted.message };
    }
    if (accepted.status !== 'accepted') {
      return { kind: 'unconfirmed' };
    }
    const settled =
      await backgroundApiProxy.serviceStaking.waitForServerExecutedOrder({
        networkId: request.networkId,
        accountId: request.accountId,
        expectedAccountAddress: request.expectedAccountAddress,
        orderId: accepted.orderId,
        refreshScope: { provider: request.provider, vault: request.vault },
      });
    if (settled.status === 'success') {
      return { kind: 'success', amount: settled.order?.amount };
    }
    if (settled.status === 'failed') {
      return { kind: 'failed', message: settled.order?.errorMessage };
    }
    if (settled.status === 'accountChanged') return { kind: 'dismissed' };
    // Only a confirmed in-flight order warrants the background progress copy.
    return settled.order?.status === 'created' ||
      settled.order?.status === 'pending'
      ? { kind: 'timeout' }
      : { kind: 'unconfirmed' };
  };

  const result = await Promise.race([
    // A lost background reply cannot establish that the conversion failed.
    wait().catch((): IAttemptResult => ({ kind: 'unconfirmed' })),
    dismissed,
  ]);
  if (!result) return { kind: 'dismissed' };
  await dialog.close();
  return result;
}

/** A result dialog; resolves once it is gone, true when its main button closed it. */
function showResult({
  icon,
  tone,
  title,
  description,
  confirmText,
  cancelText,
}: {
  icon: IKeyOfIcons;
  tone?: 'success' | 'destructive';
  title: string;
  description: string;
  confirmText: string;
  cancelText?: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let confirmed = false;
    Dialog.show({
      icon,
      tone,
      title,
      description,
      onConfirmText: confirmText,
      // The destructive tone colors the icon; the button stays the plain
      // primary one, since Try again is not a destructive action.
      confirmButtonProps: { variant: 'primary' },
      onConfirm: () => {
        confirmed = true;
      },
      showCancelButton: Boolean(cancelText),
      onCancelText: cancelText,
      onClose: () => resolve(confirmed),
    });
  });
}

/**
 * Converts under the dialog and reports how it ended. A failure offers
 * another try, which reruns the conversion alone. Resolves once the result
 * dialog, if any, is closed.
 */
export async function runClaimConversion({
  intl,
  isCurrent,
  request,
  symbol,
  amount,
}: IClaimConversionParams): Promise<IClaimConversionOutcome> {
  while (isCurrent()) {
    const result = await runAttempt({ intl, request, symbol });
    if (result.kind === 'dismissed' || !isCurrent()) {
      return 'dismissed';
    }
    if (result.kind === 'success') {
      await showResult({
        icon: 'CheckRadioSolid',
        tone: 'success',
        title: intl.formatMessage(
          { id: ETranslations.earn_convert_success__title },
          { symbol },
        ),
        description: intl.formatMessage(
          { id: ETranslations.earn_convert_success__desc },
          {
            // Unitas converts 1:1, so the order's USDu amount is the USDT paid.
            amount: numberFormat(result.amount || amount, {
              formatter: 'balance',
            }),
            symbol,
          },
        ),
        confirmText: intl.formatMessage({ id: ETranslations.global_done }),
      });
      return 'success';
    }
    if (result.kind === 'unconfirmed' || result.kind === 'timeout') {
      const unconfirmed = result.kind === 'unconfirmed';
      await showResult({
        icon: 'ClockTimeHistoryOutline',
        title: intl.formatMessage({
          id: unconfirmed
            ? ETranslations.keyless_deletion_result_pending__title
            : ETranslations.earn_convert_timeout__title,
        }),
        description: intl.formatMessage({
          id: unconfirmed
            ? ETranslations.keyless_deletion_status_unknown__desc
            : ETranslations.earn_convert_timeout__desc,
        }),
        confirmText: intl.formatMessage({ id: ETranslations.global_got_it }),
      });
      return result.kind;
    }
    const retry = await showResult({
      icon: 'XCircleOutline',
      tone: 'destructive',
      title: intl.formatMessage(
        { id: ETranslations.earn_convert_failed__title },
        { symbol },
      ),
      description:
        result.message ||
        intl.formatMessage({ id: ETranslations.auth_server_error_text }),
      confirmText: intl.formatMessage({ id: ETranslations.global_try_again }),
      cancelText: intl.formatMessage({ id: ETranslations.global_close }),
    });
    if (!retry) {
      return 'failed';
    }
  }
  return 'dismissed';
}
