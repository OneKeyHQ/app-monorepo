import { useCallback, useMemo } from 'react';

import { findFocusedRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Stack,
  Toast,
  ToastContent,
  resetAboveMainRoute,
  resetScanModalRoute,
  resetToRoute,
  rootNavigationRef,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { connectWalletConnectToDapp } from '@onekeyhq/kit/src/components/WalletConnect/connectWalletConnectToDapp';
import useAppNavigation, {
  type IAppNavigation,
} from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IPrimeTransferValue } from '@onekeyhq/kit-bg/src/services/ServiceScanQRCode/utils/parseQRCode/handlers/primeTransfer';
import type {
  IAnimationValue,
  IBaseValue,
  IChainValue,
  IFeaturedChangelogPreviewValue,
  IMarketDetailValue,
  IQRCodeHandlerParse,
  IUrlAccountValue,
  IWalletConnectPayValue,
  IWalletConnectValue,
} from '@onekeyhq/kit-bg/src/services/ServiceScanQRCode/utils/parseQRCode/type';
import { OneKeyErrorScanQrCodeCancel } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAppUpdateRoutes,
  EModalRewardCenterRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  EModalSignatureConfirmRoutes,
  EOnboardingPagesV2,
  ERootRoutes,
  EScanQrCodeModalPages,
} from '@onekeyhq/shared/src/routes';
import { EOnboardingV2Routes } from '@onekeyhq/shared/src/routes/onboardingv2';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  hasLightningUriScheme,
  isLnurlCode,
} from '@onekeyhq/shared/src/utils/lnUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EQRCodeHandlerType } from '@onekeyhq/shared/types/qrCode';
import type { IToken } from '@onekeyhq/shared/types/token';

import { urlAccountNavigation } from '../../Home/pages/urlAccount/urlAccountUtils';
import { marketNavigation } from '../../Market/marketUtils';
import { openWcPayDialog } from '../../WalletConnectPay/dialog/wcPayDialogStore';
import { getAccountIdOnNetwork } from '../utils/getAccountIdOnNetwork';
import {
  isInvalidQrCodeError,
  markRetryableQrParseFailure,
} from '../utils/isInvalidQrCodeError';
import { parseOnChainAmount } from '../utils/parseOnChainAmount';

export { getAccountIdOnNetwork } from '../utils/getAccountIdOnNetwork';
export { parseOnChainAmount };

let isQrWalletToastShown = false;

export type IParseQRCodeRuntimeDeps = {
  navigation: IAppNavigation;
  clipboard: ReturnType<typeof useClipboard>;
  intl: ReturnType<typeof useIntl>;
  scanRequestId?: string;
  scanRouteKey?: string;
  isCaptureCurrent?: () => boolean;
  onResultDismiss?: () => boolean;
};

export async function parseQRCodeWithDeps(
  value: Parameters<IQRCodeHandlerParse<IBaseValue>>[0],
  params: Parameters<IQRCodeHandlerParse<IBaseValue>>[1],
  {
    navigation,
    clipboard,
    intl,
    scanRequestId,
    scanRouteKey,
    isCaptureCurrent,
    onResultDismiss,
  }: IParseQRCodeRuntimeDeps,
) {
  const showCopyDialog = (content: string) => {
    Dialog.confirm({
      title: intl.formatMessage({ id: ETranslations.global_info }),
      description: content,
      onConfirmText: intl.formatMessage({
        id: ETranslations.global_copy,
      }),
      confirmButtonProps: {
        icon: 'Copy3Outline',
      },
      onConfirm: ({ preventClose }) => {
        preventClose();
        clipboard?.copyText(content);
      },
    });
  };

  if (!params) {
    return {
      type: EQRCodeHandlerType.UNKNOWN,
      data: {} as IBaseValue,
      raw: value,
    };
  }
  const { defaultHandler, popNavigation, ...options } = params;
  const scanRoute = popNavigation
    ? rootNavigationRef.current?.getCurrentRoute()
    : undefined;
  const scannerKey =
    scanRouteKey ??
    (scanRoute?.name === EScanQrCodeModalPages.ScanQrCodeStack
      ? scanRoute.key
      : undefined);
  const isScannerCurrent = () =>
    !scannerKey ||
    rootNavigationRef.current?.getCurrentRoute()?.key === scannerKey;

  const beginResultDismiss = () =>
    !onResultDismiss || (isScannerCurrent() && onResultDismiss());

  const closeScanPage = async (checkDestination = false) => {
    const mainState =
      popNavigation && checkDestination
        ? rootNavigationRef.current
            ?.getRootState()
            ?.routes.findLast((route) => route.name === ERootRoutes.Main)?.state
        : undefined;
    const destinationKey = mainState && findFocusedRoute(mainState)?.key;
    if (popNavigation) {
      if (!beginResultDismiss()) throw new OneKeyErrorScanQrCodeCancel();
      if (options?.autoExecuteParsedAction) {
        // Atomically remove all overlay routes (scan modal, ActionCenter,
        // FullScreenPush, etc.) via CommonActions.reset instead of
        // sequential goBack() calls. This avoids the native
        // UITabBarController window-nil race condition where
        // RNSScreenStack retries exhaust on stacks inside detached tab
        // views (OK-50182).
        resetAboveMainRoute();
        // Wait for modal dismiss to complete before opening new modal.
        // Web needs more time for CSS transition to finish (backdrop issue OK-52532).
        await timerUtils.wait(platformEnv.isNative ? 100 : 300);
      } else {
        // Atomically remove ScanQrCodeModal and ActionCenter routes,
        // preserving caller routes (e.g. onboarding). This avoids
        // goBack() animated dismiss which causes RNSScreenStack
        // window=NIL and blocks Fabric commits on the underlying page.
        resetScanModalRoute(scanRequestId ? { scanRequestId } : undefined);
        if (!platformEnv.isNativeIOS) {
          await timerUtils.wait(100);
        }
      }
    }
    return (
      !destinationKey ||
      rootNavigationRef.current?.getCurrentRoute()?.key === destinationKey
    );
  };

  const closeScanPageAndCopyPaymentCode = async () => {
    if (await closeScanPage(true)) showCopyDialog(value);
  };

  let result: Awaited<
    ReturnType<typeof backgroundApiProxy.serviceScanQRCode.parse>
  >;
  try {
    result = await backgroundApiProxy.serviceScanQRCode.parse(value, options);
  } catch (error) {
    // A code the scan can never accept (the error toasts itself): end the scan.
    // Any other failure leaves the page open so a scanner can retry the frame.
    if (isInvalidQrCodeError(error)) {
      await closeScanPage();
    } else {
      markRetryableQrParseFailure(error);
    }
    throw error;
  }

  if (
    isCaptureCurrent?.() === false ||
    ((onResultDismiss ||
      result.type === EQRCodeHandlerType.LIGHTNING_NETWORK ||
      hasLightningUriScheme(value)) &&
      !isScannerCurrent())
  ) {
    throw new OneKeyErrorScanQrCodeCancel();
  }

  // Manual mode: close scanner overlays and return parsed data to caller.
  if (!options?.autoExecuteParsedAction) {
    if (
      result.type !== EQRCodeHandlerType.ANIMATION_CODE ||
      (result.type === EQRCodeHandlerType.ANIMATION_CODE &&
        Boolean((result.data as IAnimationValue).fullData))
    ) {
      await closeScanPage();
    }
    return result;
  }
  // Auto-execution mode: run built-in route/action side effects by type.
  switch (result.type) {
    case EQRCodeHandlerType.REWARD_CENTER: {
      await closeScanPage();
      navigation.pushModal(EModalRoutes.MainModal, {
        screen: EModalRewardCenterRoutes.RewardCenter,
        params: {
          accountId: options?.account?.id ?? '',
          networkId: options?.network?.id ?? '',
          walletId: options?.wallet?.id ?? '',
        },
      });
      break;
    }
    case EQRCodeHandlerType.URL_ACCOUNT: {
      const urlAccountData = result.data as IUrlAccountValue;
      if (popNavigation) {
        // pushUrlAccountPage uses navigateFromOverlayToTab() which
        // atomically removes all overlay routes (scan modal +
        // ActionCenter) via reset, then switches tab and pushes
        // UrlAccountPage directly. This avoids the native
        // UITabBarController window-nil race.
        const accepted = await urlAccountNavigation.pushUrlAccountPage(
          navigation,
          {
            networkId: urlAccountData.networkId,
            address: urlAccountData.address,
          },
          beginResultDismiss,
        );
        if (!accepted) throw new OneKeyErrorScanQrCodeCancel();
      } else {
        void urlAccountNavigation.pushUrlAccountPageLanding(navigation, {
          networkId: urlAccountData.networkId,
          address: urlAccountData.address,
        });
      }
      break;
    }
    case EQRCodeHandlerType.MARKET_DETAIL:
      {
        const { coinGeckoId } = result.data as IMarketDetailValue;
        if (coinGeckoId) {
          if (popNavigation) {
            if (!beginResultDismiss()) throw new OneKeyErrorScanQrCodeCancel();
            void marketNavigation.pushDetailPageFromOverlay(navigation, {
              coinGeckoId,
            });
          } else {
            void marketNavigation.pushDetailPageFromDeeplink(navigation, {
              coinGeckoId,
            });
          }
        }
      }
      break;
    case EQRCodeHandlerType.SEND_PROTECTION:
      await closeScanPage();
      navigation.pushModal(EModalRoutes.SettingModal, {
        screen: EModalSettingRoutes.SettingProtectModal,
      });
      break;
    case EQRCodeHandlerType.UPDATE_PREVIEW: {
      await closeScanPage();
      const { openUpdatePreviewLink } =
        await import('../../../components/AppUpdate/openDesktopUpdateDetails');
      await openUpdatePreviewLink(
        (descriptor) => intl.formatMessage(descriptor),
        () =>
          navigation.pushModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.UpdatePreview,
          }),
      );
      break;
    }
    case EQRCodeHandlerType.FEATURED_CHANGELOG_PREVIEW: {
      // Ops-only Featured Changelog preview (dashboard-generated QR). Route
      // to the preview page instead of the raw Info/Copy fallback dialog.
      const { version } = result.data as IFeaturedChangelogPreviewValue;
      await closeScanPage();
      navigation.pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.FeaturedChangelogPreview,
        params: { version },
      });
      break;
    }
    case EQRCodeHandlerType.PRIME_TRANSFER:
      {
        const primeTransferData = result.data as IPrimeTransferValue;
        await closeScanPage();
        if (platformEnv.isNative) {
          await new Promise<void>((resolve) => {
            requestIdleCallback(() => resolve());
          });
        } else {
          await timerUtils.wait(600);
        }
        navigation.pushModal(EModalRoutes.PrimeModal, {
          screen: EPrimePages.PrimeTransfer,
          params: {
            code: primeTransferData.code,
            server: primeTransferData.server,
          },
        });
      }
      break;
    case EQRCodeHandlerType.BITCOIN:
    case EQRCodeHandlerType.ETHEREUM:
    case EQRCodeHandlerType.SOLANA:
    case EQRCodeHandlerType.SUI:
    case EQRCodeHandlerType.LIGHTNING_NETWORK:
      {
        if (!isScannerCurrent()) break;
        const isLightning =
          result.type === EQRCodeHandlerType.LIGHTNING_NETWORK;
        const account = options?.account;
        if (!account) {
          // No account to send from: hand the code back like any other that
          // cannot be acted on, instead of leaving the scanner open.
          await closeScanPageAndCopyPaymentCode();
          break;
        }
        const chainValue = result.data as IChainValue;
        const network = chainValue?.network;
        if (!network) {
          break;
        }
        const networkId = network?.id ?? '';

        let accountId = account.id;
        if (account.impl !== network.impl) {
          const newAccountId =
            isLightning && accountUtils.isQrAccount({ accountId })
              ? undefined
              : await getAccountIdOnNetwork({ account, network });
          if (!isScannerCurrent()) break;
          if (newAccountId) {
            accountId = newAccountId;
          } else {
            await closeScanPageAndCopyPaymentCode();
            break;
          }
        }

        const { isSingleToken } =
          await backgroundApiProxy.serviceNetwork.getVaultSettings({
            networkId: network?.id ?? '',
          });
        if (isSingleToken) {
          const nativeToken =
            await backgroundApiProxy.serviceToken.getNativeToken({
              networkId: network.id,
              accountId,
            });

          const amount = await parseOnChainAmount(result, nativeToken);
          if (!isScannerCurrent() || !(await closeScanPage(isLightning))) {
            break;
          }
          const newNetworkId =
            nativeToken?.networkId || network.id || params.network?.id || '';
          navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
            screen: EModalSignatureConfirmRoutes.TxDataInput,
            params: {
              accountId,
              networkId: newNetworkId,
              activeAccountId: accountId,
              activeNetworkId: newNetworkId,
              isNFT: false,
              token: nativeToken,
              address: chainValue.address,
              amount,
            },
          });
          break;
        }

        let selectedToken: IToken | null = null;
        if (chainValue.tokenAddress) {
          selectedToken = await backgroundApiProxy.serviceToken.getToken({
            networkId,
            accountId,
            tokenIdOnNetwork: chainValue.tokenAddress,
          });
        }

        if (!selectedToken) {
          selectedToken = await backgroundApiProxy.serviceToken.getNativeToken({
            networkId,
            accountId,
          });
        }

        await closeScanPage();
        navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
          screen: EModalSignatureConfirmRoutes.TxDataInput,
          params: {
            accountId,
            networkId,
            activeAccountId: params.account?.id,
            activeNetworkId: selectedToken?.networkId || params.network?.id,
            isNFT: false,
            token: selectedToken,
            address: chainValue.address,
            amount: await parseOnChainAmount(result, selectedToken),
          },
        });
      }
      break;
    case EQRCodeHandlerType.WALLET_CONNECT:
      {
        await closeScanPage();
        const wcValue = result.data as IWalletConnectValue;
        void connectWalletConnectToDapp(wcValue.wcUri);
      }
      break;
    case EQRCodeHandlerType.WALLET_CONNECT_PAY:
      {
        await closeScanPage();
        const wcPayValue = result.data as IWalletConnectPayValue;
        // entry decision point: without durable progress no payment can
        // complete (the options page would refuse every option upfront), so
        // refuse explicitly here instead of opening a dead-end flow. The
        // handler still recognized the link, so a wc: pay URI never
        // degrades into a silently failing dapp pairing attempt
        if (
          !(await backgroundApiProxy.serviceWalletConnectPay.supportsDurableProgress())
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.wc_pay_onchain_unsupported_platform__msg,
            }),
          });
          break;
        }
        // the pay flow is a global dialog, not a navigation route
        const { opened } = openWcPayDialog({
          paymentLink: wcPayValue.paymentLink,
        });
        if (!opened) {
          // an in-flight payment is non-dismissible; a second link must not
          // silently replace it (see wcPayDialogStore.openWcPayDialog)
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.wc_pay_payment_in_progress__msg,
            }),
          });
        }
      }
      break;
    case EQRCodeHandlerType.ANIMATION_CODE: {
      if (!isQrWalletToastShown) {
        isQrWalletToastShown = true;
        // eslint-disable-next-line no-case-declarations
        const toast = Toast.show({
          onClose: () => {
            isQrWalletToastShown = false;
          },
          children: (
            <Stack p="$4">
              <ToastContent
                title=""
                message={intl.formatMessage({
                  id: ETranslations.scan_qr_wallet_detected,
                })}
                actionsAlign="left"
                actions={[
                  <Button
                    testID="scan-qr-code-toast-btn"
                    key="1"
                    variant="primary"
                    size="small"
                    onPressIn={async () => {
                      await toast.close();
                      // Use resetToRoute to atomically replace all
                      // overlay routes (scan modal, etc.) with the
                      // target route in a single dispatch. This avoids
                      // the stale navigation reference after
                      // resetAboveMainRoute() (OK-51748).
                      resetToRoute(ERootRoutes.Onboarding, {
                        screen: EOnboardingV2Routes.OnboardingV2,
                        params: {
                          screen: EOnboardingPagesV2.ConnectQRCode,
                        },
                      });
                    }}
                  >
                    {intl.formatMessage({
                      id: ETranslations.global_connect,
                    })}
                  </Button>,
                  <Button
                    testID="scan-qr-code-btn"
                    key="2"
                    size="small"
                    onPressIn={() => {
                      void toast.close();
                    }}
                  >
                    {intl.formatMessage({
                      id: ETranslations.global_ignore,
                    })}
                  </Button>,
                ]}
              />
            </Stack>
          ),
        });
      }
      break;
    }
    default: {
      if (defaultHandler) {
        defaultHandler(value);
      } else if (hasLightningUriScheme(value) || isLnurlCode(value.trim())) {
        if (await closeScanPage(true)) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.send_invalid_lightning_payment_request,
            }),
          });
        }
      } else {
        await closeScanPage();
        showCopyDialog(value);
      }
    }
  }
  return result;
}

const useParseQRCode = () => {
  const navigation = useAppNavigation();
  const clipboard = useClipboard();
  const intl = useIntl();

  const parse: IQRCodeHandlerParse<IBaseValue> = useCallback(
    (value, params) =>
      parseQRCodeWithDeps(value, params, { navigation, clipboard, intl }),
    [navigation, clipboard, intl],
  );
  return useMemo(() => ({ parse }), [parse]);
};

export default useParseQRCode;
