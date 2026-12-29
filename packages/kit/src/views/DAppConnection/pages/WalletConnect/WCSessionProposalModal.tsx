import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';
import isFQDN from 'validator/lib/isFQDN';

import { Notice, Page, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import useDappQuery from '@onekeyhq/kit/src/hooks/useDappQuery';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountSelectorUtils from '@onekeyhq/shared/src/utils/accountSelectorUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import { WalletConnectAccountTriggerList } from '../../components/DAppAccountList';
import { DAppRequestedPermissionContent } from '../../components/DAppRequestContent';
import {
  DAppRequestFooter,
  DAppRequestLayout,
} from '../../components/DAppRequestLayout';
import { useRiskDetection } from '../../hooks/useRiskDetection';
import { DAppConnectionTestIDs } from '../../testIDs';
import DappOpenModalPage from '../DappOpenModalPage';

import type {
  IHandleAccountChanged,
  IHandleAccountChangedParams,
} from '../../hooks/useHandleAccountChanged';
import type { WalletKitTypes } from '@reown/walletkit';
import type { Verify } from '@walletconnect/types';

// UNKNOWN can echo the peer's URL. Keep that claim inside the warning only.
function getUnverifiedProposalHost(proposal: WalletKitTypes.SessionProposal) {
  const verified = proposal.verifyContext?.verified;
  if (verified?.validation !== 'UNKNOWN' || verified.isScam) return undefined;

  const url = uriUtils.safeParseURL(proposal.params.proposer.metadata.url);
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hostname.length > 253 ||
    !isFQDN(url.hostname) ||
    uriUtils.containsPunycode(url.origin) ||
    uriUtils.safeParseURL(verified.origin)?.origin !== url.origin
  ) {
    return undefined;
  }
  return url.host;
}

function SessionProposalModal() {
  const { serviceWalletConnect } = backgroundApiProxy;
  const intl = useIntl();
  const { proposal, $sourceInfo } = useDappQuery<{
    proposal: WalletKitTypes.SessionProposal;
  }>();
  const dappApprove = useDappApproveAction({
    id: $sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });
  const origin = uriUtils.safeGetWalletConnectOrigin(proposal);
  const verifiedOrigin = uriUtils.safeGetWalletConnectVerifiedOrigin({
    verifyContext: proposal.verifyContext,
    claimedOrigin: origin,
  });
  const verifyContext = useMemo<Verify.Context>(() => {
    let validation = proposal.verifyContext?.verified?.validation ?? 'UNKNOWN';
    if (!verifiedOrigin && validation !== 'INVALID') {
      validation = 'UNKNOWN';
    }
    return {
      verified: {
        ...proposal.verifyContext?.verified,
        verifyUrl: proposal.verifyContext?.verified?.verifyUrl ?? '',
        origin: verifiedOrigin ?? '',
        validation,
      },
    };
  }, [proposal.verifyContext, verifiedOrigin]);
  const {
    showContinueOperate,
    continueOperate,
    setContinueOperate,
    riskLevel,
    urlSecurityInfo,
  } = useRiskDetection({
    origin: verifiedOrigin ?? origin ?? '',
    walletConnectVerifyContext: verifyContext,
  });
  const unverifiedHost =
    urlSecurityInfo?.level === EHostSecurityLevel.Unknown
      ? getUnverifiedProposalHost(proposal)
      : undefined;

  const { result: sessionAccountsInfo } = usePromiseResult(
    async () => serviceWalletConnect.getSessionApprovalAccountInfo(proposal),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serviceWalletConnect],
  );

  const [accountChangedParamsMap, setAccountChangedParamsMap] = useState<{
    [num: number]: IHandleAccountChangedParams;
  }>({});

  const isAllAccountsSelected = useMemo(() => {
    // An empty list would settle empty namespaces, which the SDK rejects.
    if (!sessionAccountsInfo?.length) {
      return false;
    }
    const accountChangedParamsValues = Object.values(accountChangedParamsMap);
    if (accountChangedParamsValues.length !== sessionAccountsInfo.length) {
      return false;
    }
    const hasEmptyAddressAccount = accountChangedParamsValues.find(
      (item) => !item.activeAccount?.account?.address,
    );
    if (hasEmptyAddressAccount) {
      return false;
    }
    return true;
  }, [accountChangedParamsMap, sessionAccountsInfo]);

  const confirmDisabled = useMemo(() => {
    if (!continueOperate) return true;
    if (!isAllAccountsSelected) return true;
    return false;
  }, [continueOperate, isAllAccountsSelected]);

  const onApproval = useCallback(
    async (close?: (extra?: { flag?: string }) => void) => {
      const accountChangedParamsValues = Object.values(accountChangedParamsMap);
      if (accountChangedParamsValues.length !== sessionAccountsInfo?.length) {
        Toast.success({
          title: 'Please select all accounts',
        });
        return;
      }
      // Same gate as the injected-provider ConnectionModal: never attach a
      // WalletConnect session to an HD wallet that has not been backed up
      // (OK-63750). Check each distinct wallet once; the first un-backed-up
      // wallet shows the backup dialog and keeps the proposal pending.
      const walletIdsToCheck = new Set<string>();
      for (const { activeAccount } of accountChangedParamsValues) {
        if (activeAccount.wallet?.id) {
          walletIdsToCheck.add(activeAccount.wallet.id);
        }
      }
      for (const walletId of walletIdsToCheck) {
        if (
          await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
            walletId,
          })
        ) {
          return;
        }
      }
      const accountsInfo = [];
      for (const accountChangedParams of accountChangedParamsValues) {
        const { activeAccount, selectedAccount } = accountChangedParams;
        if (!activeAccount.account?.address) {
          Toast.success({
            title: `Please select ${activeAccount.network?.name ?? ''} account`,
          });
          return;
        }
        const { wallet, account, network, indexedAccount } = activeAccount;
        const accountInfo = {
          networkImpl: network?.impl ?? '',
          walletId: wallet?.id ?? '',
          indexedAccountId: indexedAccount?.id ?? '',
          networkId: network?.id ?? '',
          accountId: account.id,
          address: account.address,
          deriveType: activeAccount?.deriveType ?? 'default',

          focusedWallet: selectedAccount?.focusedWallet,
          othersWalletAccountId: selectedAccount?.othersWalletAccountId,
        };
        accountsInfo.push(accountInfo);
      }
      const supportedNamespaces =
        await serviceWalletConnect.buildWalletConnectNamespace({
          proposal,
          accountsInfo,
        });
      await dappApprove.resolve({
        close: () => {
          close?.({ flag: EDAppModalPageStatus.Confirmed });
        },
        result: { accountsInfo, supportedNamespaces },
      });
    },
    [
      dappApprove,
      accountChangedParamsMap,
      sessionAccountsInfo,
      serviceWalletConnect,
      proposal,
    ],
  );

  const handleAccountChanged = useCallback<IHandleAccountChanged>(
    (params, num) => {
      const { activeAccount, selectedAccount } = params;
      console.log(
        'connectionmodal setActiveAccount: ',
        activeAccount.account?.id,
        num,
      );
      if (typeof num === 'number') {
        setAccountChangedParamsMap((prevAccountsMap) => ({
          ...prevAccountsMap,
          [num]: {
            activeAccount,
            selectedAccount,
          },
        }));
      }
    },
    [],
  );

  useEffect(() => {
    console.log('selectedAccountsMap: ', accountChangedParamsMap);
  }, [accountChangedParamsMap]);

  return (
    <DappOpenModalPage
      dappApprove={dappApprove}
      testID={DAppConnectionTestIDs.WCSessionProposalModal}
    >
      <>
        <Page.Header headerShown={false} />
        <Page.Body>
          <DAppRequestLayout
            title={intl.formatMessage({
              id: ETranslations.dapp_connect_connection_request,
            })}
            subtitleShown={false}
            origin={verifiedOrigin ?? ''}
            urlSecurityInfo={
              urlSecurityInfo &&
              (verifyContext.verified.validation === 'INVALID' ||
                verifyContext.verified.isScam)
                ? {
                    ...urlSecurityInfo,
                    alert: intl.formatMessage({
                      id: ETranslations.dapp_connect_suspected_malicious_behavior,
                    }),
                  }
                : urlSecurityInfo
            }
          >
            {unverifiedHost ? (
              <Notice
                type="warning"
                title={intl.formatMessage(
                  { id: ETranslations.sign_guard_site_not_verified__title },
                  { host: unverifiedHost },
                )}
              />
            ) : null}
            {Array.isArray(sessionAccountsInfo) ? (
              <WalletConnectAccountTriggerList
                sceneUrl={accountSelectorUtils.buildWalletConnectSceneUrl({
                  proposalId: proposal.id,
                })}
                sessionAccountsInfo={sessionAccountsInfo}
                handleAccountChanged={handleAccountChanged}
              />
            ) : null}
            <DAppRequestedPermissionContent />
          </DAppRequestLayout>
        </Page.Body>
        <Page.Footer>
          <DAppRequestFooter
            continueOperate={continueOperate}
            setContinueOperate={(value) => setContinueOperate(!!value)}
            onConfirm={onApproval}
            onCancel={() => {
              dappApprove.reject();
            }}
            confirmButtonProps={{
              disabled: confirmDisabled,
              testID: DAppConnectionTestIDs.WCSessionApproveButton,
            }}
            cancelButtonProps={{
              testID: DAppConnectionTestIDs.WCSessionRejectButton,
            }}
            showContinueOperateCheckbox={showContinueOperate}
            riskLevel={riskLevel}
          />
        </Page.Footer>
      </>
    </DappOpenModalPage>
  );
}

export default SessionProposalModal;
