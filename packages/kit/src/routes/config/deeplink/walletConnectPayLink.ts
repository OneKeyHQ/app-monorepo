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

const pendingDesktopPayments = new Map<
  string,
  {
    deliveries: Set<() => boolean>;
    processing: Promise<boolean>;
  }
>();

function processDesktopPayment(paymentLink: string, canOpen: () => boolean) {
  const pending = pendingDesktopPayments.get(paymentLink);
  if (pending) {
    for (const isCurrent of pending.deliveries) {
      if (!isCurrent()) pending.deliveries.delete(isCurrent);
    }
    if (pending.deliveries.size) {
      pending.deliveries.add(canOpen);
      return pending.processing;
    }
  }

  const deliveries = new Set([canOpen]);
  // Join before recognition and the async capability check so a duplicate
  // delivered while locked observes the same result after unlock.
  const processing = processPaymentCandidate(paymentLink, () =>
    Array.from(deliveries).some((isCurrent) => isCurrent()),
  ).finally(() => {
    if (pendingDesktopPayments.get(paymentLink)?.processing === processing) {
      pendingDesktopPayments.delete(paymentLink);
    }
  });
  pendingDesktopPayments.set(paymentLink, { deliveries, processing });
  return processing;
}

async function processPaymentCandidate(
  paymentLink: string,
  canOpen: () => boolean,
): Promise<boolean> {
  if (
    !(await backgroundApiProxy.serviceWalletConnectPay.isPaymentLink({
      uri: paymentLink,
    }))
  ) {
    return false;
  }
  // entry decision point: without durable progress no payment can complete,
  // so refuse explicitly. The link was recognized as a payment link, so it
  // must still be consumed here — falling through would hand a pay URI to
  // dapp pairing, which fails silently
  if (!canOpen()) return true;
  const supportsDurableProgress =
    await backgroundApiProxy.serviceWalletConnectPay.supportsDurableProgress();
  if (!canOpen()) return true;
  if (!supportsDurableProgress) {
    Toast.error({
      // same as openWalletConnectPayModal: no React tree here, event-time
      // eslint-disable-next-line onekey/no-app-locale-main-thread
      title: appLocale.intl.formatMessage({
        id: ETranslations.wc_pay_onchain_unsupported_platform__msg,
      }),
    });
    return true;
  }
  if (platformEnv.isDesktop) {
    await openWalletConnectPayModal(paymentLink, canOpen);
  } else {
    void openWalletConnectPayModal(paymentLink, canOpen).catch(() => {
      defaultLogger.app.error.log('WalletConnect Pay deep link dialog failed');
    });
  }
  return true;
}

/**
 * Routes a WalletConnect Pay candidate. A negative recognition verdict lets
 * the deep link handler fall through to pairing.
 *
 * Loaded on demand to keep the payment dialog off the main startup graph.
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
  const canOpen = () =>
    !platformEnv.isDesktop ||
    (!resetUtils.getIsResetting() && (isCurrentDelivery?.() ?? true));
  const accepted = await (platformEnv.isDesktop && isCurrentDelivery
    ? processDesktopPayment(payLinkCandidate, canOpen)
    : processPaymentCandidate(payLinkCandidate, canOpen));
  if (!accepted) return undefined;
  return { type: 'walletConnectPay', url, urlExtracted: payLinkCandidate };
}
