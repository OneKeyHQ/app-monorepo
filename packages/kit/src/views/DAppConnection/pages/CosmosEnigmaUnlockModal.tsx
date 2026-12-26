import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import { Checkbox, Page } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useDappApproveAction from '../../../hooks/useDappApproveAction';
import useDappQuery from '../../../hooks/useDappQuery';
import { DAppAccountListStandAloneItemReadonly } from '../components/DAppAccountList';
import {
  DAppRequestFooter,
  DAppRequestLayout,
} from '../components/DAppRequestLayout';
import { DAppUnlockContent } from '../components/DAppUnlockContent';
import { useRiskDetection } from '../hooks/useRiskDetection';

import DappOpenModalPage from './DappOpenModalPage';

function CosmosEnigmaUnlockModal() {
  const { $sourceInfo, accountId, networkId, isDecrypt, unlockOnly } =
    useDappQuery<{
      walletId: string;
      accountId: string;
      networkId: string;
      // False for the public key and encrypting.
      isDecrypt?: boolean;
      // Nothing to agree to: only the passcode is missing.
      unlockOnly?: boolean;
    }>();

  const dappApprove = useDappApproveAction({
    id: $sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });

  const {
    showContinueOperate,
    continueOperate,
    setContinueOperate,
    riskLevel,
    urlSecurityInfo,
  } = useRiskDetection({
    origin: $sourceInfo?.origin ?? '',
    walletConnectVerifyContext: $sourceInfo?.walletConnectVerifyContext,
    isWalletConnectRequest: $sourceInfo?.isWalletConnectRequest,
  });

  const intl = useIntl();
  // Ticked from the start, as a site asks for many messages.
  const [dontAskAgain, setDontAskAgain] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  const onSubmit = useCallback(
    async (close?: (extra?: { flag?: string }) => void) => {
      try {
        setIsLoading(true);
        await backgroundApiProxy.servicePassword.promptPasswordVerify();

        void dappApprove.resolve({
          result: { dontAskAgain },
          close: () => {
            close?.({ flag: EDAppModalPageStatus.Confirmed });
          },
        });
      } catch (_e) {
        // The request is answered, and pressing again would not change it.
        dappApprove.reject({ close });
      } finally {
        setIsLoading(false);
      }
    },
    [dappApprove, dontAskAgain],
  );

  // A warning about the site has to be accepted on the page, as for a question.
  if (unlockOnly && !showContinueOperate) {
    return (
      <DappOpenModalPage dappApprove={dappApprove}>
        <DAppUnlockContent
          isSiteChecked={continueOperate}
          onUnlocked={onSubmit}
        />
      </DappOpenModalPage>
    );
  }

  return (
    <DappOpenModalPage dappApprove={dappApprove}>
      <>
        <Page.Header headerShown={false} />
        <Page.Body>
          <DAppRequestLayout
            sourceInfo={$sourceInfo}
            title={intl.formatMessage({
              id: isDecrypt
                ? ETranslations.dapp_connect_decrypted_request
                : ETranslations.dapp_connect_encrypted_request,
            })}
            subtitle={intl.formatMessage(
              {
                id: isDecrypt
                  ? ETranslations.dapp_connect_allow_to_access_your_chain_decrypted_message
                  : ETranslations.dapp_connect_allow_to_access_your_chain_encrypted_message,
              },
              {
                chain: 'Secret Network',
              },
            )}
            origin={$sourceInfo?.origin ?? ''}
            urlSecurityInfo={urlSecurityInfo}
          >
            <DAppAccountListStandAloneItemReadonly
              accountId={accountId}
              networkId={networkId}
            />
            {unlockOnly ? null : (
              <Checkbox
                testID="d-app-connection-checkbox"
                label={intl.formatMessage({
                  id: ETranslations.dapp_connect_do_not_ask_again,
                })}
                value={dontAskAgain}
                onChange={(checked) => setDontAskAgain(!!checked)}
              />
            )}
          </DAppRequestLayout>
        </Page.Body>
        <Page.Footer>
          <DAppRequestFooter
            continueOperate={continueOperate}
            setContinueOperate={(checked) => {
              setContinueOperate(!!checked);
            }}
            onConfirm={onSubmit}
            onCancel={() => dappApprove.reject()}
            confirmButtonProps={{
              loading: isLoading,
              disabled: !continueOperate,
            }}
            showContinueOperateCheckbox={showContinueOperate}
            riskLevel={riskLevel}
          />
        </Page.Footer>
      </>
    </DappOpenModalPage>
  );
}

export default CosmosEnigmaUnlockModal;
