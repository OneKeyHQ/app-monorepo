/* eslint-disable no-continue */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isNil, isUndefined } from 'lodash';
import { type IntlShape, useIntl } from 'react-intl';

import {
  Accordion,
  Button,
  Dialog,
  Notice,
  NumberSizeableText,
  Page,
  SizableText,
  Stack,
  XStack,
  YStack,
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EResponseCode } from '@onekeyhq/shared/src/consts/requestConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type {
  IOneKeyError,
  IOneKeyRpcError,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isHardwareInterruptErrorByCode } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  EModalApprovalManagementRoutes,
  IModalApprovalManagementParamList,
} from '@onekeyhq/shared/src/routes/approvalManagement';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  ERevokeProgressState,
  ERevokeTxStatus,
  type IRevokeTxStatus,
} from '@onekeyhq/shared/types/approval';
import type { ISendSelectedFeeInfo } from '@onekeyhq/shared/types/fee';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { PrimeFreeTrialRemainingHint } from '../../Prime/components/PrimeFreeTrialRemainingHint';
import {
  isPrimeFreeTrialUserCancelError,
  usePrimeFreeTrialUsage,
} from '../../Prime/hooks/usePrimeFreeTrialUsage';
import BulkRevokeItem from '../components/BulkRevokeItem';
import BulkRevokeResources from '../components/BulkRevokeResources';
import { useBulkRevokeResources } from '../hooks/useBulkRevokeResources';
import { ApprovalManagementTestIDs } from '../testIDs';
import {
  estimateRevokeTxFee,
  getRevokeFeeNative,
  getRevokeFillUpAmount,
  getRevokeGroupKey,
  orderRevokeGroupRental,
  orderRevokeTxsByGroup,
  prepareRevokeGroup,
} from '../utils/bulkRevokeUtils';

import type { IRevokeGroupRental } from '../utils/bulkRevokeUtils';
import type { RouteProp } from '@react-navigation/core';

function getConfirmText({
  intl,
  progressState,
}: {
  intl: IntlShape;
  progressState: ERevokeProgressState;
}) {
  if (progressState === ERevokeProgressState.NotStarted) {
    return intl.formatMessage({
      id: ETranslations.global_bulk_revoke,
    });
  }
  if (progressState === ERevokeProgressState.Finished) {
    return intl.formatMessage({
      id: ETranslations.global_finish,
    });
  }

  return progressState === ERevokeProgressState.InProgress
    ? intl.formatMessage({
        id: ETranslations.global_pause,
      })
    : intl.formatMessage({
        id: ETranslations.global_resume,
      });
}

function BulkRevoke() {
  const intl = useIntl();
  const route =
    useRoute<
      RouteProp<
        IModalApprovalManagementParamList,
        EModalApprovalManagementRoutes.BulkRevoke
      >
    >();

  const { contractMap } = route.params;

  // Free trial (free users only, started when the user presses start).
  // ServiceSend marks the usage consumed at the broadcast point; this page
  // settles a round without any broadcast and decides whether a retry needs
  // a new start. Refs only: the loop keeps running after unmount.
  const {
    startUsage,
    settleUsage,
    prepareRetryUsage: prepareRetryFreeTrialUsage,
  } = usePrimeFreeTrialUsage({
    featureId: EPrimeFeatures.BulkRevoke,
  });
  const freeTrialUsageIdRef = useRef<string | undefined>(undefined);
  const freeTrialRetryAttemptIdRef = useRef<string | undefined>(undefined);
  const freeTrialUsageSucceededRef = useRef(false);
  const freeTrialRoundCancelledRef = useRef(false);
  const retryStartingRef = useRef(false);
  const [isRetryStarting, setIsRetryStarting] = useState(false);
  const startingRef = useRef(false);
  const [isStarting, setIsStarting] = useState(false);

  // The revokes of one account on one network are signed one after another,
  // so what a group needs before signing is prepared once, ahead of its
  // first revoke.
  const [unsignedTxs, setUnsignedTxs] = useState<IUnsignedTxPro[]>(() =>
    orderRevokeTxsByGroup(route.params.unsignedTxs),
  );

  const networkStatusRef = useRef<
    Record<
      string,
      {
        isInsufficientFunds: boolean;
        nativeBalance: string;
        fillUpAmount: string;
        nativeSymbol: string;
      }
    >
  >({});

  const navigation = useAppNavigation();

  const [settings] = useSettingsPersistAtom();

  const [revokeTxsStatusMap, setRevokeTxsStatusMap] = useState<
    Record<string, IRevokeTxStatus>
  >({});

  const [progressState, setProgressState] = useState<ERevokeProgressState>(
    ERevokeProgressState.NotStarted,
  );
  const isNotStarted = progressState === ERevokeProgressState.NotStarted;

  // What the revokes of an account take together where they share its
  // resources (TRON), and the one rental that pays for all of them.
  const resources = useBulkRevokeResources({ unsignedTxs, isNotStarted });
  const { isRentalEnabled, setResourceFee } = resources;
  // What the rentals of this run cost: paid once for a group, on top of
  // what each of its revokes pays.
  const [rentalFeeFiat, setRentalFeeFiat] = useState('0');

  const [currentProcessIndex, setCurrentProcessIndex] = useState(0);

  const isAborted = useRef(false);
  const progressStateRef = useRef(progressState);

  // Parks a paused run until it is resumed or cancelled. Resolves to false
  // once the run is aborted so the caller leaves the loop without touching
  // the device or the network again: an abort that lands while the run is
  // parked here is only observable after the wait returns.
  const waitUntilInProgress: () => Promise<boolean> = useCallback(async () => {
    if (isAborted.current) return false;
    if (progressStateRef.current === ERevokeProgressState.InProgress) {
      return true;
    }
    await timerUtils.wait(1000);
    return waitUntilInProgress();
  }, [isAborted]);

  const { succeededTxCount, skippedTxCount, failedTxCount, totalFeeFiat } =
    useMemo(() => {
      let _succeededTxCount = 0;
      let _skippedTxCount = 0;
      let _failedTxCount = 0;
      let _totalFeeFiat = new BigNumber(rentalFeeFiat);

      Object.values(revokeTxsStatusMap).forEach((status) => {
        if (status.status === ERevokeTxStatus.Succeeded) {
          _succeededTxCount += 1;
          _totalFeeFiat = _totalFeeFiat.plus(status.feeFiat ?? 0);
        } else if (status.status === ERevokeTxStatus.Skipped) {
          _skippedTxCount += 1;
        } else if (status.status === ERevokeTxStatus.Failed) {
          _failedTxCount += 1;
        }
      });

      return {
        succeededTxCount: _succeededTxCount,
        skippedTxCount: _skippedTxCount,
        failedTxCount: _failedTxCount,
        totalFeeFiat: _totalFeeFiat.toFixed(),
      };
    }, [revokeTxsStatusMap, rentalFeeFiat]);

  const runRevokeLoop = useCallback(async () => {
    // The balance can't pay: this revoke fails with what to top up, and the
    // rest of its network is skipped from here on.
    const failForInsufficientFunds = ({
      uuid,
      networkId,
      fillUpAmount,
      nativeSymbol,
    }: {
      uuid: string;
      networkId: string;
      fillUpAmount: string;
      nativeSymbol: string | undefined;
    }) => {
      networkStatusRef.current[networkId] = {
        ...networkStatusRef.current[networkId],
        isInsufficientFunds: true,
        fillUpAmount,
        nativeSymbol: nativeSymbol ?? '',
      };
      setRevokeTxsStatusMap((prev) => ({
        ...prev,
        [uuid]: {
          isInsufficientFunds: true,
          status: ERevokeTxStatus.Failed,
          skippedReason: intl.formatMessage(
            {
              id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
            },
            {
              symbol: nativeSymbol,
              amount: fillUpAmount,
            },
          ),
        },
      }));
    };
    // Per run: a retry prepares the groups it signs again.
    const preparedGroups = new Set<string>();
    // The rental each group's revokes are signed with, and the groups whose
    // rental could not be ordered, with what went wrong.
    const groupRentals = new Map<string, IRevokeGroupRental>();
    const failedGroups = new Map<string, string>();
    const nonceRequiredByNetwork = new Map<string, boolean>();

    for (let i = 0; i < unsignedTxs?.length; i += 1) {
      const tx = unsignedTxs[i];

      setCurrentProcessIndex(i);

      if (accountUtils.isWatchingAccount({ accountId: tx.accountId ?? '' })) {
        setRevokeTxsStatusMap((prev) => ({
          ...prev,
          [tx.uuid ?? '']: {
            status: ERevokeTxStatus.Skipped,
            skippedReason: intl.formatMessage({
              id: ETranslations.wallet_error_trade_with_watched_account,
            }),
          },
        }));
        // eslint-disable-next-line no-continue
        continue;
      }

      if (!(await waitUntilInProgress())) {
        break;
      }
      const uuid = tx.uuid ?? '';

      if (!uuid || !tx.networkId || !tx.accountId) {
        throw new OneKeyLocalError(
          `params missing: uuid: ${uuid}, networkId: ${
            tx.networkId ?? ''
          }, accountId: ${tx.accountId ?? ''}`,
        );
      }

      const groupKey = getRevokeGroupKey(tx);
      const expiringRental = groupRentals.get(groupKey);
      if (expiringRental && Date.now() >= expiringRental.validUntil) {
        // The rented resources are no longer counted on: this revoke and the
        // rest of its group pay for themselves again, from a balance that is
        // read anew.
        groupRentals.delete(groupKey);
        delete networkStatusRef.current[tx.networkId];
      }
      // Set while the rental of the group is ordered and paid: a failure
      // there stops the whole group.
      let isOrderingRental = false;

      try {
        if (
          isNil(networkStatusRef.current[tx.networkId ?? '']?.nativeBalance)
        ) {
          const nativeTokenAddress =
            await backgroundApiProxy.serviceToken.getNativeTokenAddress({
              networkId: tx.networkId,
            });
          const resp = await backgroundApiProxy.serviceToken.fetchTokensDetails(
            {
              accountId: tx.accountId,
              networkId: tx.networkId,
              contractList: [nativeTokenAddress],
            },
          );

          if (resp && resp[0] && !isNil(resp[0].balanceParsed)) {
            networkStatusRef.current[tx.networkId ?? ''] = {
              ...networkStatusRef.current[tx.networkId ?? ''],
              nativeBalance: resp[0].balanceParsed,
              nativeSymbol: resp[0].info?.symbol,
            };
          }
        }
      } catch (error) {
        console.error('=====>>>>>> fetchAccountNativeBalance error', error);
      }

      if (!(await waitUntilInProgress())) {
        break;
      }

      try {
        if (networkStatusRef.current[tx.networkId ?? '']?.isInsufficientFunds) {
          const nativeSymbol =
            networkStatusRef.current[tx.networkId ?? '']?.nativeSymbol;
          setRevokeTxsStatusMap((prev) => ({
            ...prev,
            [uuid]: {
              isInsufficientFunds: true,
              status: ERevokeTxStatus.Skipped,
              skippedReason: intl.formatMessage(
                {
                  id: ETranslations.wallet_approval_bulk_revoke_status_skipped_reason_insufficient_gas,
                },
                {
                  symbol: nativeSymbol,
                },
              ),
            },
          }));
          continue;
        }

        const groupFailure = failedGroups.get(groupKey);
        if (!isUndefined(groupFailure)) {
          // oxlint-disable-next-line no-loop-func
          setRevokeTxsStatusMap((prev) => ({
            ...prev,
            [uuid]: {
              status: ERevokeTxStatus.Skipped,
              skippedReason: groupFailure,
            },
          }));
          continue;
        }

        setRevokeTxsStatusMap((prev) => ({
          ...prev,
          [uuid]: {
            status: ERevokeTxStatus.Processing,
          },
        }));

        let nonceRequired = nonceRequiredByNetwork.get(tx.networkId);
        if (isUndefined(nonceRequired)) {
          ({ nonceRequired } =
            await backgroundApiProxy.serviceNetwork.getVaultSettings({
              networkId: tx.networkId,
            }));
          nonceRequiredByNetwork.set(tx.networkId, nonceRequired);
          if (!(await waitUntilInProgress())) {
            break;
          }
        }

        if (!preparedGroups.has(groupKey)) {
          // Once per run, also when a revoke is tried again after the device
          // was interrupted while signing it. A group whose rental payment
          // was interrupted is not prepared yet, and is prepared again.
          const groupTxs = unsignedTxs
            .slice(i)
            .filter((item) => getRevokeGroupKey(item) === groupKey);
          const isRentalOn = isRentalEnabled(groupKey);
          const prepared = await prepareRevokeGroup({
            accountId: tx.accountId,
            networkId: tx.networkId,
            unsignedTxs: groupTxs,
            nativeBalance:
              networkStatusRef.current[tx.networkId]?.nativeBalance,
            nonceRequired,
            isRentalEnabled: isRentalOn,
          });
          // Nothing is ordered for a run that was paused or left meanwhile.
          if (!(await waitUntilInProgress())) {
            break;
          }
          if (!prepared.isReady) {
            preparedGroups.add(groupKey);
            failForInsufficientFunds({
              uuid,
              networkId: tx.networkId,
              fillUpAmount: prepared.fillUpAmount,
              nativeSymbol:
                prepared.nativeSymbol ??
                networkStatusRef.current[tx.networkId]?.nativeSymbol,
            });
            continue;
          }
          if (prepared.resourceFee) {
            setResourceFee(groupKey, prepared.resourceFee);
          }
          if (isRentalOn && prepared.resourceFee?.rental) {
            isOrderingRental = true;
            const groupRental = await orderRevokeGroupRental({
              accountId: tx.accountId,
              networkId: tx.networkId,
              unsignedTxs: groupTxs,
              resourceFee: prepared.resourceFee,
            });
            isOrderingRental = false;
            if (groupRental) {
              groupRentals.set(groupKey, groupRental);
              setRentalFeeFiat((prev) =>
                new BigNumber(prev).plus(groupRental.paidFiat).toFixed(),
              );
            }
          }
          preparedGroups.add(groupKey);
          if (!(await waitUntilInProgress())) {
            break;
          }
        }

        // The txs were built together before this page opened, and a network
        // may refuse a tx that was built too long ago (TRON, ten minutes). The
        // tx is refreshed when its turn comes, under the same uuid; most
        // networks return it as it is.
        let updatedTx = tx;
        try {
          updatedTx =
            await backgroundApiProxy.serviceSend.refreshExpiringUnsignedTx({
              accountId: tx.accountId,
              networkId: tx.networkId,
              unsignedTx: tx,
            });
        } catch {
          // The tx as built before goes on; the node has the last word.
        }

        if (!(await waitUntilInProgress())) {
          break;
        }

        const accountAddress =
          await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
            networkId: tx.networkId,
            accountId: tx.accountId,
          });

        if (!(await waitUntilInProgress())) {
          break;
        }

        const { feeInfo, feeResult } = await estimateRevokeTxFee({
          accountId: tx.accountId,
          networkId: tx.networkId,
          accountAddress,
          unsignedTx: updatedTx,
        });
        // With the resources of its group rented, a revoke pays its part of
        // what still burns. Its own estimate may not see them yet.
        const rental = groupRentals.get(groupKey);
        const feeNative = rental?.txFeeNative ?? getRevokeFeeNative(feeResult);

        const nativeBalance =
          networkStatusRef.current[tx.networkId]?.nativeBalance;
        if (
          !isNil(nativeBalance) &&
          new BigNumber(nativeBalance).lt(feeNative)
        ) {
          failForInsufficientFunds({
            uuid,
            networkId: tx.networkId,
            fillUpAmount: getRevokeFillUpAmount({ feeNative, nativeBalance }),
            nativeSymbol: feeInfo.common.nativeSymbol,
          });
          continue;
        }

        if (!(await waitUntilInProgress())) {
          break;
        }

        const isFeeInfoOverflow =
          await backgroundApiProxy.serviceSend.preCheckIsFeeInfoOverflow({
            encodedTx: updatedTx.encodedTx,
            feeAmount: feeResult.totalNative,
            feeTokenSymbol: feeInfo.common.nativeSymbol,
            networkId: tx.networkId,
            accountAddress,
          });

        if (!(await waitUntilInProgress())) {
          break;
        }

        if (isFeeInfoOverflow) {
          setRevokeTxsStatusMap((prev) => ({
            ...prev,
            [uuid]: {
              status: ERevokeTxStatus.Skipped,
              skippedReason: intl.formatMessage({
                id: ETranslations.wallet_approval_bulk_revoke_status_paused_reason_excessive_gas,
              }),
            },
          }));
          // eslint-disable-next-line no-continue
          continue;
        }

        if (isUndefined(updatedTx.nonce)) {
          // A network without a nonce (TRON) has none to ask for: the tx
          // only takes its fee.
          const nonce = nonceRequired
            ? await backgroundApiProxy.serviceSend.getNextNonce({
                accountId: tx.accountId,
                networkId: tx.networkId,
                accountAddress,
              })
            : undefined;
          updatedTx = await backgroundApiProxy.serviceSend.updateUnsignedTx({
            networkId: tx.networkId,
            accountId: tx.accountId,
            unsignedTx: updatedTx,
            nonceInfo: isUndefined(nonce) ? undefined : { nonce },
            feeInfo,
          });
        }
        if (!(await waitUntilInProgress())) {
          break;
        }

        const sendSelectedFeeInfo: ISendSelectedFeeInfo = {
          feeInfo,
          total: feeResult.total,
          totalNative: feeResult.totalNative,
          totalFiat: feeResult.totalFiat,
          totalNativeForDisplay: feeResult.totalNativeForDisplay,
          totalFiatForDisplay: feeResult.totalFiatForDisplay,
        };

        const roundUsageId = freeTrialUsageIdRef.current;
        const result =
          await backgroundApiProxy.serviceSend.batchSignAndSendTransaction({
            accountId: tx.accountId,
            networkId: tx.networkId,
            unsignedTxs: [updatedTx],
            feeInfos: [sendSelectedFeeInfo],
            transferPayload: undefined,
            tronResourceRentalInfo: rental?.rentalInfo,
            freeTrialUsage: roundUsageId
              ? {
                  featureId: EPrimeFeatures.BulkRevoke,
                  usageId: roundUsageId,
                  analyticsRetryAttemptId: freeTrialRetryAttemptIdRef.current,
                }
              : undefined,
          });
        if (roundUsageId) {
          freeTrialUsageSucceededRef.current = true;
        }

        if (
          !isNil(networkStatusRef.current[tx.networkId ?? '']?.nativeBalance)
        ) {
          networkStatusRef.current[tx.networkId ?? ''].nativeBalance =
            new BigNumber(
              networkStatusRef.current[tx.networkId ?? '']?.nativeBalance,
            )
              .minus(feeNative)
              .toFixed();
        }
        if (!(await waitUntilInProgress())) {
          break;
        }

        // Read the result here, inside the try: a state updater runs during
        // render, where a malformed result would take the whole page down
        // instead of marking this tx as failed.
        const txId = result[0].signedTx.txid;
        setRevokeTxsStatusMap((prev) => ({
          ...prev,
          [uuid]: {
            status: ERevokeTxStatus.Succeeded,
            txId,
            feeBalance: rental?.txFeeNative ?? feeResult.totalNativeForDisplay,
            feeSymbol: feeInfo.common.nativeSymbol,
            feeFiat: rental?.txFeeFiat ?? feeResult.totalFiatForDisplay,
          },
        }));
      } catch (error: unknown) {
        let passphraseEnabled;
        let deviceCommunicationError;
        if (isPrimeFreeTrialUserCancelError(error)) {
          freeTrialRoundCancelledRef.current = true;
        }
        if (
          isHardwareInterruptErrorByCode({
            error: error as IOneKeyError,
          })
        ) {
          i -= 1;
          deviceCommunicationError = true;
          setProgressState(ERevokeProgressState.Paused);
          progressStateRef.current = ERevokeProgressState.Paused;
          setRevokeTxsStatusMap((prev) => ({
            ...prev,
            [uuid]: {
              status: ERevokeTxStatus.Paused,
            },
          }));
        }

        if (
          errorUtils.isErrorByClassName({
            error,
            className: EOneKeyErrorClassNames.DeviceNotOpenedPassphrase,
          })
        ) {
          const p = (error as IOneKeyError).payload as
            | {
                connectId: string;
                deviceId: string;
              }
            | undefined;
          passphraseEnabled = await new Promise((resolve) => {
            Dialog.show({
              title: intl.formatMessage({
                id: ETranslations.passphrase_disabled_dialog_title,
              }),
              description: intl.formatMessage({
                id: ETranslations.passphrase_disabled_dialog_desc,
              }),
              onConfirmText: intl.formatMessage({
                id: ETranslations.global_enable,
              }),
              onCancel: (close) => {
                void close();
                resolve(false);
              },
              onConfirm: async () => {
                try {
                  await backgroundApiProxy.serviceHardware.setPassphraseEnabled(
                    {
                      walletId: '',
                      connectId: p?.connectId,
                      featuresDeviceId: p?.deviceId,
                      passphraseEnabled: true,
                    },
                  );
                  resolve(true);
                  i -= 1;
                } catch {
                  resolve(false);
                }
              },
            });
          });
        }

        if (!passphraseEnabled && !deviceCommunicationError) {
          if (
            (error as { code: number }).code ===
            EResponseCode.insufficient_funds_for_tx_fee
          ) {
            networkStatusRef.current[tx.networkId ?? ''] = {
              ...networkStatusRef.current[tx.networkId ?? ''],
              isInsufficientFunds: true,
            };
          }

          const failureReason =
            (error as { data: { data: IOneKeyRpcError } }).data?.data?.res
              ?.error?.message ??
            (error as Error).message ??
            error;
          if (isOrderingRental) {
            // Without the rental none of the group is signed: its revokes
            // would burn what the rental was to save.
            failedGroups.set(groupKey, failureReason);
          }

          // oxlint-disable-next-line no-loop-func
          setRevokeTxsStatusMap((prev) => ({
            ...prev,
            [uuid]: {
              isInsufficientFunds:
                (error as { code: number }).code ===
                EResponseCode.insufficient_funds_for_tx_fee,
              status: ERevokeTxStatus.Failed,
              skippedReason: failureReason,
            },
          }));
        }
      }
    }
    setProgressState(ERevokeProgressState.Finished);
  }, [unsignedTxs, waitUntilInProgress, intl, isRentalEnabled, setResourceFee]);

  usePromiseResult(async () => {
    if (isNotStarted) {
      return;
    }
    try {
      await runRevokeLoop();
    } finally {
      // Round over and every broadcast of it has returned: settle a usage
      // without any broadcast right away (the background ignores this once a
      // broadcast succeeded).
      const roundUsageId = freeTrialUsageIdRef.current;
      if (
        roundUsageId &&
        (!freeTrialUsageSucceededRef.current ||
          freeTrialRetryAttemptIdRef.current)
      ) {
        void settleUsage(
          roundUsageId,
          isAborted.current || freeTrialRoundCancelledRef.current
            ? 'cancelled'
            : 'failed',
          freeTrialRetryAttemptIdRef.current,
        );
      }
    }
    // Re-runs exactly when the loop itself changes (retry resets the txs)
    // and once when the user starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runRevokeLoop, isNotStarted]);

  const renderBulkRevokeAlert = useCallback(() => {
    return (
      <Stack pb="$2" px="$5">
        <Notice
          title={intl.formatMessage({
            id: ETranslations.wallet_approval_bulk_revoke_alert,
          })}
          type="warning"
        />
      </Stack>
    );
  }, [intl]);

  const renderBulkRevokeList = useCallback(() => {
    return (
      <Stack flex={1} pb="$5">
        <Accordion
          overflow="hidden"
          width="100%"
          type="multiple"
          defaultValue={[]}
        >
          {unsignedTxs?.map((tx) => (
            <BulkRevokeItem
              key={tx.uuid ?? ''}
              unsignedTx={tx}
              revokeTxsStatusMap={revokeTxsStatusMap}
              contractMap={contractMap}
            />
          ))}
        </Accordion>
      </Stack>
    );
  }, [unsignedTxs, revokeTxsStatusMap, contractMap]);

  useEffect(() => {
    progressStateRef.current = progressState;
  }, [progressState]);

  // Leaving the page stops the loop right away and keeps a start still
  // pending from running a round.
  useEffect(() => {
    isAborted.current = false;
    return () => {
      isAborted.current = true;
    };
  }, []);

  useEffect(() => {
    const handleVisibilityStateChange = (visible: boolean) => {
      if (
        visible === false &&
        progressState === ERevokeProgressState.InProgress
      ) {
        setProgressState(ERevokeProgressState.Paused);
        setRevokeTxsStatusMap((prev) => ({
          ...prev,
          [unsignedTxs[currentProcessIndex]?.uuid ?? '']: {
            status: ERevokeTxStatus.Paused,
          },
        }));
      }
    };
    handleVisibilityStateChange(getCurrentVisibilityState());
    const removeSubscription = onVisibilityStateChange(
      handleVisibilityStateChange,
    );
    return removeSubscription;
  }, [currentProcessIndex, unsignedTxs, progressState]);

  // Nothing runs, and no free use is reserved, until the user presses start.
  const { isLoading: isResourcesLoading } = resources;
  const handleStart = useCallback(async () => {
    // The free energy of a group may still be on its way: a start now could
    // rent what is about to be delivered.
    if (startingRef.current || isResourcesLoading) {
      return;
    }
    startingRef.current = true;
    setIsStarting(true);
    try {
      const outcome = await startUsage({
        networkId: unsignedTxs[0]?.networkId,
      });
      if (outcome.status === 'rejected' || outcome.status === 'error') {
        return;
      }
      if (isAborted.current) {
        // The page was closed while starting: release the new reservation.
        if (outcome.status === 'granted') {
          void settleUsage(outcome.usageId, 'cancelled');
        }
        return;
      }
      if (outcome.status === 'granted') {
        freeTrialUsageIdRef.current = outcome.usageId;
        freeTrialUsageSucceededRef.current = false;
      }
      // The loop reads the ref; set it now so it does not wait a tick.
      progressStateRef.current = ERevokeProgressState.InProgress;
      setProgressState(ERevokeProgressState.InProgress);
    } finally {
      startingRef.current = false;
      setIsStarting(false);
    }
  }, [startUsage, settleUsage, unsignedTxs, isResourcesLoading]);

  const handleOnConfirm = useCallback(() => {
    if (progressState === ERevokeProgressState.NotStarted) {
      void handleStart();
      return;
    }
    if (progressState === ERevokeProgressState.Finished) {
      defaultLogger.prime.usage.bulkRevokeSuccess({
        revokeCount: succeededTxCount,
      });
      navigation.popStack();
      return;
    }

    if (progressState === ERevokeProgressState.InProgress) {
      setProgressState(ERevokeProgressState.Paused);
      setRevokeTxsStatusMap((prev) => ({
        ...prev,
        [unsignedTxs[currentProcessIndex]?.uuid ?? '']: {
          status: ERevokeTxStatus.Paused,
        },
      }));
    } else {
      setProgressState(ERevokeProgressState.InProgress);
      setRevokeTxsStatusMap((prev) => ({
        ...prev,
        [unsignedTxs[currentProcessIndex]?.uuid ?? '']: {
          status: ERevokeTxStatus.Processing,
        },
      }));
    }
  }, [
    progressState,
    navigation,
    currentProcessIndex,
    unsignedTxs,
    succeededTxCount,
    handleStart,
  ]);

  // Retry of failed items after the round finished. A usage with a
  // broadcast is reused; a settled usage without one needs a new start, and
  // a rejected start keeps the result page untouched.
  const prepareRetryUsage = useCallback(async () => {
    // A retry while the round still runs keeps the current usage.
    if (progressState !== ERevokeProgressState.Finished) {
      return true;
    }
    const prepared = await prepareRetryFreeTrialUsage({
      usageId: freeTrialUsageIdRef.current,
      succeededLocally: freeTrialUsageSucceededRef.current,
      isCallerGone: () => isAborted.current,
    });
    freeTrialRetryAttemptIdRef.current = prepared.analyticsRetryAttemptId;
    if (prepared.isNewUsage) {
      freeTrialUsageIdRef.current = prepared.usageId;
      freeTrialUsageSucceededRef.current = false;
    }
    return prepared.proceed;
  }, [prepareRetryFreeTrialUsage, progressState]);

  const handleOnCancel = useCallback(async () => {
    const canRetry =
      progressState === ERevokeProgressState.Finished &&
      (skippedTxCount !== 0 || failedTxCount !== 0);
    if (!canRetry) {
      isAborted.current = true;
      setProgressState(ERevokeProgressState.Aborted);
      navigation.popStack();
      return;
    }
    if (retryStartingRef.current) {
      return;
    }
    retryStartingRef.current = true;
    setIsRetryStarting(true);
    try {
      if (!(await prepareRetryUsage())) {
        return;
      }
    } finally {
      retryStartingRef.current = false;
      setIsRetryStarting(false);
    }
    freeTrialRoundCancelledRef.current = false;
    setProgressState(ERevokeProgressState.InProgress);
    // The restarted loop reads the ref before the effect syncing it has run;
    // without this it idles one poll interval before the first tx.
    progressStateRef.current = ERevokeProgressState.InProgress;
    networkStatusRef.current = {};
    // The retried list is shorter than the finished one; the index from the
    // previous run must not outlive it.
    setCurrentProcessIndex(0);
    setRentalFeeFiat('0');
    setUnsignedTxs((prev) =>
      prev.filter(
        (tx) =>
          revokeTxsStatusMap[tx.uuid ?? '']?.status !==
          ERevokeTxStatus.Succeeded,
      ),
    );
    setRevokeTxsStatusMap({});
  }, [
    progressState,
    skippedTxCount,
    failedTxCount,
    navigation,
    revokeTxsStatusMap,
    prepareRetryUsage,
  ]);

  return (
    <Page
      scrollEnabled
      onClose={() => {
        if (progressState !== ERevokeProgressState.Finished) {
          isAborted.current = true;
          setProgressState(ERevokeProgressState.Aborted);
        }
      }}
    >
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.wallet_approval_bulk_revoke,
        })}
      />
      <Page.Body>
        {renderBulkRevokeAlert()}
        <BulkRevokeResources
          groups={resources.groups}
          isEditable={isNotStarted}
          onRentalEnabledChange={resources.setRentalEnabled}
          signIn={resources.signIn}
          isSigningIn={resources.isSigningIn}
        />
        {renderBulkRevokeList()}
      </Page.Body>
      <Page.Footer>
        <Page.FooterActions
          // Before start the footer only holds the free-use hint, kept above
          // the button on wide screens too.
          {...(isNotStarted
            ? {
                gap: '$3',
                $gtMd: { flexDirection: 'column', alignItems: 'flex-end' },
              }
            : {})}
          onConfirm={handleOnConfirm}
          onConfirmText={getConfirmText({
            intl,
            progressState,
          })}
          confirmButtonProps={{
            loading: isStarting,
            disabled: isStarting || (isNotStarted && isResourcesLoading),
          }}
          cancelButton={
            progressState === ERevokeProgressState.Finished &&
            skippedTxCount === 0 &&
            failedTxCount === 0 ? undefined : (
              <Button
                testID={ApprovalManagementTestIDs.bulkRevokeCancelRetryBtn}
                $md={
                  {
                    flexGrow: 1,
                    flexBasis: 0,
                    size: 'large',
                  } as any
                }
                loading={isRetryStarting}
                disabled={isRetryStarting}
                onPress={() => {
                  void handleOnCancel();
                }}
              >
                {progressState === ERevokeProgressState.Finished &&
                (failedTxCount !== 0 || skippedTxCount !== 0)
                  ? `${intl.formatMessage({
                      id: ETranslations.global_retry,
                    })} (${failedTxCount + skippedTxCount})`
                  : intl.formatMessage({
                      id: ETranslations.global_close,
                    })}
              </Button>
            )
          }
        >
          {isNotStarted ? (
            <PrimeFreeTrialRemainingHint
              featureId={EPrimeFeatures.BulkRevoke}
              $md={{ alignSelf: 'center', textAlign: 'center' }}
              $gtMd={{ flex: 1 }}
            />
          ) : (
            <YStack
              gap="$1"
              $md={{
                width: '100%',
                pb: '$2.5',
              }}
            >
              <XStack
                alignItems="center"
                gap="$2"
                $md={{
                  justifyContent: 'space-between',
                }}
              >
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.global_process,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium">
                  {`${currentProcessIndex + 1}/${
                    unsignedTxs?.length ?? 0
                  } (${succeededTxCount} ${intl.formatMessage({
                    id: ETranslations.wallet_approval_bulk_revoke_status_succeeded,
                  })}, ${failedTxCount} ${intl.formatMessage({
                    id: ETranslations.wallet_approval_bulk_revoke_status_failed,
                  })}, ${skippedTxCount} ${intl.formatMessage({
                    id: ETranslations.wallet_approval_bulk_revoke_status_skipped,
                  })})`}
                </SizableText>
              </XStack>
              {progressState === ERevokeProgressState.Finished ? (
                <XStack
                  alignItems="center"
                  $md={{
                    justifyContent: 'space-between',
                  }}
                  gap="$2"
                >
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.wallet_approval_bulk_revoke_total_gas,
                    })}
                  </SizableText>
                  <NumberSizeableText
                    size="$bodyMdMedium"
                    formatter="value"
                    formatterOptions={{
                      currency: settings.currencyInfo.symbol,
                    }}
                  >
                    {totalFeeFiat ?? '-'}
                  </NumberSizeableText>
                </XStack>
              ) : null}
            </YStack>
          )}
        </Page.FooterActions>
      </Page.Footer>
    </Page>
  );
}

export default BulkRevoke;
