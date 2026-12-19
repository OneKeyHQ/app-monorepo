import { useEffect } from 'react';

import { useIntl } from 'react-intl';

import {
  Toast,
  areToastsSuppressed,
  subscribeToastsSuppressed,
} from '@onekeyhq/components';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

export function TwapCancellationContainer() {
  const intl = useIntl();

  useEffect(() => {
    let disposed = false;
    let running = false;
    let queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const presented = new Set<string>();
    const canShow = () =>
      !disposed && getCurrentVisibilityState() && !areToastsSuppressed();

    const poll = async () => {
      clearTimeout(timer);
      if (!canShow()) return;
      if (running) {
        queued = true;
        return;
      }

      running = true;
      let retry = false;
      try {
        const { pending, failures } =
          await backgroundApiProxy.serviceSwap.pollTwapCancellations();
        const results = await Promise.allSettled(
          failures.map(async ({ orderId, networkId, txId }) => {
            if (!canShow()) return false;
            const toastId = `twap-cancel:${networkId}:${txId}`;
            if (!presented.has(toastId)) {
              const shown = await new Promise<boolean>((resolve) => {
                const handle = Toast.error({
                  toastId,
                  title: intl.formatMessage({
                    id: ETranslations.swap_twap_cancel_order__title,
                  }),
                  message: intl.formatMessage({
                    id: ETranslations.swap_review_transaction_failed,
                  }),
                  onVisibleDismiss: () => resolve(canShow()),
                  onClose: () => resolve(false),
                });
                if (!handle) resolve(false);
              });
              if (!shown) return false;
              // Retry a failed acknowledgement without repeating the toast.
              presented.add(toastId);
            }
            await backgroundApiProxy.serviceSwap.acknowledgeTwapCancelFailure({
              orderId,
              txId,
            });
            presented.delete(toastId);
            return true;
          }),
        );
        retry =
          pending || results.some((r) => r.status === 'rejected' || !r.value);
      } catch (error) {
        errorUtils.autoPrintErrorIgnore(error);
        retry = true;
      } finally {
        running = false;
        if (canShow() && (queued || retry)) {
          timer = setTimeout(() => void poll(), queued ? 0 : 10_000);
        }
        queued = false;
      }
    };

    const wake = () => void poll();
    appEventBus.on(EAppEventBusNames.TwapCancellationChanged, wake);
    const unsubscribeVisibility = onVisibilityStateChange(wake);
    const unsubscribeLock = subscribeToastsSuppressed(wake);
    wake();
    return () => {
      disposed = true;
      clearTimeout(timer);
      unsubscribeVisibility();
      unsubscribeLock();
      appEventBus.off(EAppEventBusNames.TwapCancellationChanged, wake);
    };
  }, [intl]);

  return null;
}
