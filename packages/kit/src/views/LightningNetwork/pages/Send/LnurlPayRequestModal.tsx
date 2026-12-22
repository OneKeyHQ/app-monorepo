import { useCallback, useMemo, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import useDappQuery from '@onekeyhq/kit/src/hooks/useDappQuery';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import DappOpenModalPage from '@onekeyhq/kit/src/views/DAppConnection/pages/DappOpenModalPage';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalSignatureConfirmRoutes,
  IModalSignatureConfirmParamList,
} from '@onekeyhq/shared/src/routes';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import {
  findLnurl,
  isLightningAddress,
} from '@onekeyhq/shared/src/utils/lnUrlUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';
import {
  ELightningUnit,
  type ILNURLPaymentInfo,
} from '@onekeyhq/shared/types/lightning';

import {
  DAppAccountListStandAloneItem,
  DAppAccountListStandAloneItemReadonly,
} from '../../../DAppConnection/components/DAppAccountList';
import {
  DAppRequestFooter,
  DAppRequestLayout,
} from '../../../DAppConnection/components/DAppRequestLayout';
import { useRiskDetection } from '../../../DAppConnection/hooks/useRiskDetection';
import LNSendPaymentForm from '../../components/LNSendPaymentForm';

import type { ISendPaymentFormValues } from '../../components/LNSendPaymentForm';
import type { RouteProp } from '@react-navigation/core';

function LnurlPayRequestModal() {
  const intl = useIntl();
  const route =
    useRoute<
      RouteProp<
        IModalSignatureConfirmParamList,
        EModalSignatureConfirmRoutes.LnurlPayRequest
      >
    >();
  const routeParams = route.params;
  const dAppQuery =
    useDappQuery<
      IModalSignatureConfirmParamList[EModalSignatureConfirmRoutes.LnurlPayRequest]
    >();
  const { $sourceInfo } = dAppQuery;
  const { accountId, networkId, lnurlDetails, transfersInfo } =
    routeParams.isSendFlow ? routeParams : dAppQuery;

  const dappApprove = useDappApproveAction({
    id: $sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });

  const [lnUnit, setLnUnit] = useState<ELightningUnit>(ELightningUnit.SATS);

  const origin = useMemo(() => {
    if (lnurlDetails?.url) {
      return new URL(lnurlDetails.url).origin;
    }
    return undefined;
  }, [lnurlDetails?.url]);

  const [isLoading, setIsLoading] = useState(false);
  const signatureConfirm = useSignatureConfirm({ accountId, networkId });

  const {
    showContinueOperate,
    continueOperate,
    setContinueOperate,
    riskLevel,
    urlSecurityInfo,
  } = useRiskDetection({ origin: origin ?? '' });

  // The bounds are in thousandths of a sat. Self-custody Lightning pays whole
  // sats only, so its minimum rounds up, and a range with no whole sat in it,
  // such as a fixed 1,500 thousandths of a sat, cannot be paid.
  const isLightningSpark =
    networkUtils.isLightningSparkNetworkByNetworkId(networkId);
  const minSats = Number(lnurlDetails?.minSendable ?? 0) / 1000;
  const amountMin = isLightningSpark ? Math.ceil(minSats) : Math.floor(minSats);
  const amountMax = Math.floor(Number(lnurlDetails?.maxSendable ?? 0) / 1000);
  const maxSendable = Number(lnurlDetails?.maxSendable ?? 0);
  const hasNoWholeSatAmount =
    isLightningSpark && maxSendable > 0 && amountMin * 1000 > maxSendable;
  const useFormReturn = useForm<ISendPaymentFormValues>({
    defaultValues: {
      amount: amountMin > 0 && amountMin === amountMax ? `${amountMin}` : '',
      comment: '',
    },
  });
  const amountValue = useFormReturn.watch('amount');
  const isAmountEmpty = useMemo(
    () => !String(amountValue ?? '').trim(),
    [amountValue],
  );

  const commentAllowedLength = useMemo(() => {
    if (
      lnurlDetails &&
      typeof lnurlDetails.commentAllowed === 'number' &&
      lnurlDetails.commentAllowed > 0
    ) {
      return lnurlDetails.commentAllowed;
    }
    return 0;
  }, [lnurlDetails]);

  const onConfirm = useCallback(
    async (close?: (extra?: { flag?: string }) => void) => {
      if (!lnurlDetails) return;
      if (isLoading) return;
      const isValid = await useFormReturn.trigger();
      if (!isValid) {
        return;
      }

      setIsLoading(true);

      const { serviceLightning } = backgroundApiProxy;
      const formValue = useFormReturn.getValues();

      let response: ILNURLPaymentInfo;

      const amountSats =
        lnUnit === ELightningUnit.BTC
          ? chainValueUtils.convertBtcToSats(formValue.amount ?? 0)
          : (formValue.amount ?? 0);

      const amount = new BigNumber(amountSats).times(1000).toNumber(); // convert to millisatoshis
      // Rejecting a site's request drops its callback, so the form closes with it: a retry from a form left open could
      // pay without the site ever hearing back. A wallet send has no site to answer and stays open for a retry.
      const rejectRequest = () => {
        dappApprove.reject({
          close: routeParams.isSendFlow ? undefined : () => close?.(),
        });
      };
      try {
        const params: {
          amount: number;
          comment?: string;
        } = {
          amount,
          comment: formValue.comment ? formValue.comment : undefined,
        };
        response = await serviceLightning.fetchLnurlPayRequestResult({
          callback: lnurlDetails.callback,
          params,
        });
      } catch (e: any) {
        console.log('fetchLnurlPayRequestResult error: ', e);
        setIsLoading(false);
        rejectRequest();
        const message = (e as Error)?.message ?? e;
        throw new OneKeyError({
          message,
          autoToast: true,
        });
      }

      try {
        const paymentRequest = response.pr;
        const isValidInvoice = await serviceLightning.verifyInvoice({
          paymentInfo: response,
          metadata: lnurlDetails.metadata,
          amount,
          networkId,
          accountId,
        });
        if (!isValidInvoice) {
          // The callback's invoice differs from the amount or metadata the user approved, so it must never reach the
          // confirmation; the catch below rejects the request and shows this message.
          throw new OneKeyError({
            message: intl.formatMessage({
              id: ETranslations.dapp_connect_msg_invalid_lightning_payment_request,
            }),
          });
        }
        const transferInfo = transfersInfo[0];
        const lnurl = findLnurl(transferInfo.to ?? '');
        const newTransfersInfo: ITransferInfo[] = [
          {
            ...transferInfo,
            to: paymentRequest,
            lnurlPaymentInfo: response,
            lightningAddress: isLightningAddress(transferInfo.to)
              ? transferInfo.to
              : undefined,
            lnurl: lnurl ?? undefined,
          },
        ];
        await signatureConfirm.normalizeTxConfirm({
          transfersInfo: newTransfersInfo,
          sameModal: true,
          // A Lightning address sent to from the wallet floats over this form as any send does; a site's pay request
          // keeps the confirmation on its own page, whose close answers the site.
          floatsOverForm: routeParams.isSendFlow,
          onSuccess: () => {
            if (!routeParams.isSendFlow) {
              void dappApprove.resolve({
                close: () => {
                  close?.({ flag: EDAppModalPageStatus.Confirmed });
                },
                result: {
                  status: 'OK',
                  data: undefined,
                },
              });
            }
          },
          onFail: () => {
            if (!routeParams.isSendFlow) {
              void dappApprove.reject();
            }
          },
        });
      } catch (e: any) {
        console.log('lnurl withdraw error: ', e);
        rejectRequest();
        const message = (e as Error)?.message ?? e;
        throw new OneKeyError({
          message,
          autoToast: true,
        });
      } finally {
        setIsLoading(false);
      }
    },
    [
      lnurlDetails,
      isLoading,
      useFormReturn,
      lnUnit,
      dappApprove,
      networkId,
      accountId,
      transfersInfo,
      signatureConfirm,
      intl,
      routeParams.isSendFlow,
    ],
  );

  return (
    <DappOpenModalPage dappApprove={dappApprove}>
      <>
        <Page.Header headerShown={false} />
        <Page.Body>
          <DAppRequestLayout
            title={intl.formatMessage({
              id: ETranslations.dapp_connect_lnurl_pay_request,
            })}
            subtitleShown={false}
            origin={origin ?? ''}
            urlSecurityInfo={urlSecurityInfo}
          >
            {routeParams.isSendFlow ? (
              <DAppAccountListStandAloneItemReadonly
                accountId={accountId}
                networkId={networkId}
              />
            ) : (
              <DAppAccountListStandAloneItem readonly />
            )}
            <LNSendPaymentForm
              accountId={accountId}
              networkId={networkId}
              useFormReturn={useFormReturn}
              amount={amountMin === amountMax ? amountMin : undefined}
              amountReadOnly={amountMin === amountMax}
              minimumAmount={amountMin}
              maximumAmount={amountMax}
              commentAllowedLength={commentAllowedLength}
              metadata={lnurlDetails.metadata}
              lnUnit={lnUnit}
              setLnUnit={setLnUnit}
            />
          </DAppRequestLayout>
        </Page.Body>
        <Page.Footer>
          <DAppRequestFooter
            confirmText={intl.formatMessage({
              id: ETranslations.global_continue,
            })}
            continueOperate={continueOperate}
            setContinueOperate={(checked) => {
              setContinueOperate(!!checked);
            }}
            onConfirm={onConfirm}
            onCancel={() => {
              if (!routeParams.isSendFlow) {
                dappApprove.reject();
              }
            }}
            confirmButtonProps={{
              loading: isLoading,
              disabled:
                !continueOperate || isAmountEmpty || hasNoWholeSatAmount,
            }}
            showContinueOperateCheckbox={showContinueOperate}
            riskLevel={riskLevel}
          />
        </Page.Footer>
      </>
    </DappOpenModalPage>
  );
}

export default LnurlPayRequestModal;
