import { isNativeTablet } from '@onekeyhq/components/src/hooks/useIsTablet';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import type {
  EAppEventBusNames,
  IAppEventBusPayload,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EDAppConnectionModal,
  EModalRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

export function navigateModalFromBackground(
  payload: IAppEventBusPayload[EAppEventBusNames.NavigateModalFromBackgroundThread],
) {
  const params = payload.params as
    | { screen?: unknown; params?: { screen?: unknown } }
    | undefined;
  if (
    platformEnv.isNative &&
    (payload.screen === ERootRoutes.Modal ||
      payload.screen === ERootRoutes.iOSFullScreen ||
      payload.screen === ERootRoutes.WalletConnectApproval) &&
    params?.screen === EModalRoutes.DAppConnectionModal &&
    params.params?.screen ===
      EDAppConnectionModal.WalletConnectSessionProposalModal
  ) {
    // Dismiss in the main runtime without blocking approval navigation, even
    // if loading the helper or closing the dialog fails or never settles.
    void import('../components/WalletConnect/connectWalletConnectToDapp')
      .then(({ closeWalletConnectConnectionProgress }) =>
        closeWalletConnectConnectionProgress(),
      )
      .catch(() => undefined);
  }
  const navigation = appGlobals.$navigationRef.current;
  // A request in a confirmation sheet gets a sheet of its own: navigating would reuse the sheet on top, such as the
  // wallet's own confirmation, and push the site's request into it.
  if (payload.screen === ERootRoutes.ConfirmSheet) {
    // Tablets keep the modal, as the wallet's own confirmations do (useIsConfirmSheetEnabled). The background can't
    // tell an Android tablet from a phone, so its request moves back to the modal here.
    if (isNativeTablet()) {
      navigation?.navigate(ERootRoutes.Modal, payload.params);
      return;
    }
    navigation?.dispatch({
      type: 'PUSH',
      payload: { name: payload.screen, params: payload.params },
    });
    return;
  }
  navigation?.navigate(payload.screen, payload.params);
}
