import { useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import { getSignGuardVerdict } from './signGuardVerdict';

import type { ISignGuardVerdict } from './signGuardVerdict';
import type { ISecurityCheckViewModel } from '../SecurityCheckCard/securityCheckModel';

// What SignGuard says about the request on screen; nothing until its check has ended. A check that runs again for the same
// request (an amount edited, say) leaves what it last said until it ends.
export function useSignGuardVerdict({
  isEnabled,
  requestKey,
  model,
  host,
  siteDetail,
  isSiteCheckFailed,
  components,
  alerts,
  unsignedMessage,
  isPlainText,
  accountAddress,
  alertTitle,
}: Omit<Parameters<typeof getSignGuardVerdict>[0], 'model' | 'intl'> & {
  // The request is read, and this is the page that says it.
  isEnabled: boolean;
  requestKey: string;
  model: ISecurityCheckViewModel;
}): ISignGuardVerdict | undefined {
  const intl = useIntl();
  const verdict = useMemo(
    () =>
      isEnabled && !model.isPending
        ? getSignGuardVerdict({
            model,
            host,
            siteDetail,
            isSiteCheckFailed,
            components,
            alerts,
            unsignedMessage,
            isPlainText,
            accountAddress,
            alertTitle,
            intl,
          })
        : undefined,
    [
      accountAddress,
      alertTitle,
      alerts,
      components,
      host,
      intl,
      isEnabled,
      isPlainText,
      isSiteCheckFailed,
      model,
      siteDetail,
      unsignedMessage,
    ],
  );
  const saidRef = useRef<
    { requestKey: string; verdict: ISignGuardVerdict } | undefined
  >(undefined);
  if (verdict) {
    saidRef.current = { requestKey, verdict };
  }
  const said = saidRef.current;
  return (
    verdict ?? (said?.requestKey === requestKey ? said.verdict : undefined)
  );
}
