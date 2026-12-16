import { Toast } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { whenAppUnlocked } from '../../../utils/passwordUtils';
import { openWcPayDialog } from '../../../views/WalletConnectPay/dialog/wcPayDialogStore';

export type IWalletConnectPayLinkResult = {
  type: 'walletConnectPay';
  url: string;
  urlExtracted: string;
};

// The pay flow is a global dialog driven by wcPayDialogStore, not a
// navigation route. The store holds state (not an event), so a deep link
// drained at desktop cold start — before the dialog container has mounted —
// is not lost: the container reads the current state on mount. No
// navigation-retry loop needed anymore.
async function openWalletConnectPayModal(
  paymentLink: string,
  canOpen: () => boolean,
) {
  // The payment's deadline keeps ticking while the app is locked.
  await whenAppUnlocked();
  if (!canOpen()) return;
  const { opened } = openWcPayDialog({ paymentLink });
  if (!opened) {
    // An in-flight payment is non-dismissible.
    Toast.error({
      // eslint-disable-next-line onekey/no-app-locale-main-thread
      title: appLocale.intl.formatMessage({
        id: ETranslations.wc_pay_payment_in_progress__msg,
      }),
    });
  }
}

/**
 * Routes a WalletConnect Pay link (wc:...?pay=..., an extracted ?uri=, or a
 * direct https payment link) into the payment flow. Returns undefined when
 * the strict isPaymentLink verdict rejects the candidate so the deep link
 * handler falls through to dapp pairing.
 *
 * Loaded on demand by the deep link handler: the pay entry (dialog store,
 * copy, toasts) must stay off the main startup graph.
 */
export async function handleWalletConnectPayLink({
  url,
  payLinkCandidate,
  isCurrentDelivery,
}: {
  url: string;
  payLinkCandidate: string;
  isCurrentDelivery?: () => boolean;
}): Promise<IWalletConnectPayLinkResult | undefined> {
  if (
    !(await backgroundApiProxy.serviceWalletConnectPay.isPaymentLink({
      uri: payLinkCandidate,
    }))
  ) {
    return undefined;
  }
  // entry decision point: without durable progress no payment can complete,
  // so refuse explicitly. The link was recognized as a payment link, so it
  // must still be consumed here — falling through would hand a pay URI to
  // dapp pairing, which fails silently
  const result: IWalletConnectPayLinkResult = {
    type: 'walletConnectPay',
    url,
    urlExtracted: payLinkCandidate,
  };
  const canOpen = () =>
    !platformEnv.isDesktop ||
    (!resetUtils.getIsResetting() && (isCurrentDelivery?.() ?? true));
  if (!canOpen()) return result;
  const supportsDurableProgress =
    await backgroundApiProxy.serviceWalletConnectPay.supportsDurableProgress();
  if (!canOpen()) return result;
  if (!supportsDurableProgress) {
    Toast.error({
      // same as openWalletConnectPayModal: no React tree here, event-time
      // eslint-disable-next-line onekey/no-app-locale-main-thread
      title: appLocale.intl.formatMessage({
        id: ETranslations.wc_pay_onchain_unsupported_platform__msg,
      }),
    });
    return result;
  }
  const opening = openWalletConnectPayModal(payLinkCandidate, canOpen);
  if (platformEnv.isDesktop) {
    await opening;
  } else {
    void opening.catch(() => {
      defaultLogger.app.error.log('WalletConnect Pay deep link dialog failed');
    });
  }
  return result;
}
