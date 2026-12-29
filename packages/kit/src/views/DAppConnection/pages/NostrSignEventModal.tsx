import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Page,
  SizableText,
  TextArea,
  YStack,
} from '@onekeyhq/components';
import type { INostrEvent } from '@onekeyhq/core/src/chains/nostr/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEventKind, ENostrSignType } from '@onekeyhq/shared/src/types/nostr';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useDappApproveAction from '../../../hooks/useDappApproveAction';
import useDappQuery from '../../../hooks/useDappQuery';
import {
  DAppAccountListStandAloneItem,
  DAppAccountListStandAloneItemReadonly,
} from '../components/DAppAccountList';
import {
  DAppRequestFooter,
  DAppRequestLayout,
} from '../components/DAppRequestLayout';
import { DAppUnlockContent } from '../components/DAppUnlockContent';
import { useRiskDetection } from '../hooks/useRiskDetection';

import DappOpenModalPage from './DappOpenModalPage';

const NOSTR_EVENT_KIND_TRANSLATION_IDS = {
  [EEventKind.Metadata]: ETranslations.dapp_connect_nostr_event_kind_0,
  [EEventKind.Text]: ETranslations.dapp_connect_nostr_event_kind_1,
  [EEventKind.RelayRec]: ETranslations.dapp_connect_nostr_event_kind_2,
  [EEventKind.Contacts]: ETranslations.dapp_connect_nostr_event_kind_3,
  [EEventKind.DM]: ETranslations.dapp_connect_nostr_event_kind_4,
  [EEventKind.Deleted]: ETranslations.dapp_connect_nostr_event_kind_5,
  [EEventKind.Reaction]: ETranslations.dapp_connect_nostr_event_kind_7,
  [EEventKind.BadgeAward]: ETranslations.dapp_connect_nostr_event_kind_8,
  [EEventKind.ChannelCreation]: ETranslations.dapp_connect_nostr_event_kind_40,
  [EEventKind.ChannelMetadata]: ETranslations.dapp_connect_nostr_event_kind_41,
  [EEventKind.ChannelMessage]: ETranslations.dapp_connect_nostr_event_kind_42,
  [EEventKind.ChannelHideMessage]:
    ETranslations.dapp_connect_nostr_event_kind_43,
  [EEventKind.Reporting]: ETranslations.dapp_connect_nostr_event_kind_1984,
  [EEventKind.ZapRequest]: ETranslations.dapp_connect_nostr_event_kind_9734,
  [EEventKind.Zap]: ETranslations.dapp_connect_nostr_event_kind_9735,
  [EEventKind.RelayListMetadata]:
    ETranslations.dapp_connect_nostr_event_kind_10002,
  [EEventKind.ClientAuthentication]:
    ETranslations.dapp_connect_nostr_event_kind_22242,
  [EEventKind.NostrConnect]: ETranslations.dapp_connect_nostr_event_kind_24133,
  [EEventKind.ProfileBadges]: ETranslations.dapp_connect_nostr_event_kind_30008,
  [EEventKind.BadgeDefinition]:
    ETranslations.dapp_connect_nostr_event_kind_30009,
  [EEventKind.LongFormContent]:
    ETranslations.dapp_connect_nostr_event_kind_30023,
  [EEventKind.ApplicationSpecificData]:
    ETranslations.dapp_connect_nostr_event_kind_30078,
} as const;

function NostrSignEventModal() {
  const {
    $sourceInfo,
    event,
    pubkey,
    plaintext,
    ciphertext,
    sigHash,
    walletId,
    accountId,
    networkId,
    unlockOnly,
  } = useDappQuery<{
    event?: INostrEvent;
    pubkey?: string;
    plaintext?: string;
    ciphertext?: string;
    sigHash?: string;
    walletId: string;
    accountId: string;
    networkId: string;
    // The site may already decrypt: only the passcode is missing.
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
  } = useRiskDetection({ origin: $sourceInfo?.origin ?? '' });

  const intl = useIntl();
  const [displayDetails, setDisplayDetails] = useState(false);
  // Ticked from the start for decrypting, as a chat asks for many messages.
  const [dontAskAgain, setDontAskAgain] = useState(!!ciphertext);
  const [isLoading, setIsLoading] = useState(false);

  const signType = useMemo<ENostrSignType | undefined>(() => {
    if (event) {
      return ENostrSignType.signEvent;
    }
    if (sigHash) {
      return ENostrSignType.signSchnorr;
    }
    if (pubkey && plaintext) {
      return ENostrSignType.encrypt;
    }
    if (pubkey && ciphertext) {
      return ENostrSignType.decrypt;
    }
  }, [pubkey, plaintext, event, ciphertext, sigHash]);
  const isDecrypt = signType === ENostrSignType.decrypt;

  const content = useMemo(() => {
    if (signType === ENostrSignType.encrypt) {
      return plaintext;
    }
    if (signType === ENostrSignType.decrypt) {
      return ciphertext;
    }
    if (signType === ENostrSignType.signSchnorr) {
      return sigHash;
    }
    return (
      event?.content ??
      `(${intl.formatMessage({
        id: ETranslations.dapp_connect_msg_no_content,
      })})`
    );
  }, [signType, event, plaintext, ciphertext, sigHash, intl]);

  const eventKindText = useMemo(() => {
    if (signType !== ENostrSignType.signEvent) {
      return '';
    }
    const eventKind = Number(event?.kind) as EEventKind;
    const translationId = NOSTR_EVENT_KIND_TRANSLATION_IDS[eventKind];
    if (translationId) {
      return intl.formatMessage({
        id: translationId,
      });
    }
    return intl.formatMessage(
      { id: ETranslations.dapp_connect_nostr_event_kind_unknown },
      { kind: event?.kind },
    );
  }, [intl, signType, event]);

  const title = useMemo(() => {
    if (signType === ENostrSignType.encrypt) {
      return intl.formatMessage({
        id: ETranslations.dapp_connect_encrypted_request,
      });
    }
    if (signType === ENostrSignType.decrypt) {
      return intl.formatMessage({
        id: ETranslations.dapp_connect_decrypted_request,
      });
    }
    return intl.formatMessage({
      id: ETranslations.dapp_connect_signature_request,
    });
  }, [intl, signType]);

  const subtitle = useMemo(() => {
    if (signType === ENostrSignType.encrypt) {
      return intl.formatMessage(
        {
          id: ETranslations.dapp_connect_allow_to_access_your_chain_encrypted_message,
        },
        {
          chain: 'Nostr',
        },
      );
    }
    if (signType === ENostrSignType.decrypt) {
      return intl.formatMessage(
        {
          id: ETranslations.dapp_connect_allow_to_access_your_chain_decrypted_message,
        },
        {
          chain: 'Nostr',
        },
      );
    }
    return intl.formatMessage(
      {
        id: ETranslations.dapp_connect_allow_to_access_your_chain_message_signature,
      },
      {
        chain:
          signType === ENostrSignType.signSchnorr ? 'Nostr Schnorr' : 'Nostr',
      },
    );
  }, [intl, signType]);

  const onSubmit = useCallback(
    async (close?: (extra?: { flag?: string }) => void) => {
      try {
        const { serviceNostr, servicePassword } = backgroundApiProxy;
        setIsLoading(true);

        // check password in memory
        const password = await servicePassword.getCachedPassword();
        // The answer for a hardware wallet needs neither passcode nor device.
        const isHwAnswer = isDecrypt && accountUtils.isHwWallet({ walletId });
        if (!password && !isHwAnswer) {
          await servicePassword.promptPasswordVerifyByAccount({ accountId });
        }

        let result:
          | { data: INostrEvent }
          | { data: string }
          | { data: { dontAskAgain: boolean } }
          | undefined;
        if (signType === ENostrSignType.signEvent) {
          result = await serviceNostr.signEvent({
            event: event ?? ({} as INostrEvent),
            walletId,
            accountId,
            networkId,
            options: {
              origin: $sourceInfo?.origin ?? '',
              autoSign: dontAskAgain,
            },
          });
        } else if (signType === ENostrSignType.encrypt) {
          result = await serviceNostr.encrypt({
            pubkey: pubkey ?? '',
            plaintext: plaintext ?? '',
            walletId,
            accountId,
            networkId,
          });
        } else if (isDecrypt) {
          // Only the answer: the message is decrypted after this page.
          result = { data: { dontAskAgain } };
        } else if (signType === ENostrSignType.signSchnorr) {
          result = await serviceNostr.signSchnorr({
            sigHash: sigHash ?? '',
            walletId,
            accountId,
            networkId,
          });
        }
        console.log('====> result: ', result);
        setTimeout(() => {
          void dappApprove.resolve({
            result: result?.data ?? null,
            close: () => {
              close?.({ flag: EDAppModalPageStatus.Confirmed });
            },
          });
        }, 300);
      } catch (_e) {
        // The request is answered, and pressing again would not change it.
        dappApprove.reject({ close: isDecrypt ? close : undefined });
      } finally {
        setIsLoading(false);
      }
    },
    [
      event,
      signType,
      walletId,
      accountId,
      networkId,
      dappApprove,
      pubkey,
      plaintext,
      sigHash,
      dontAskAgain,
      isDecrypt,
      $sourceInfo?.origin,
    ],
  );

  const renderEventDetails = useCallback(() => {
    if (!event) return null;
    return (
      <YStack gap="$2">
        <Button
          testID="d-app-connection-render-event-details-btn"
          variant="secondary"
          onPress={() => setDisplayDetails(!displayDetails)}
        >
          {displayDetails
            ? intl.formatMessage({
                id: ETranslations.dapp_connect_hide_full_message,
              })
            : intl.formatMessage({
                id: ETranslations.dapp_connect_view_full_message,
              })}
        </Button>
        {displayDetails ? (
          <TextArea
            editable={false}
            numberOfLines={11}
            testID="d-app-connection-render-event-details-textarea"
            value={JSON.stringify(event, null, 2)}
          />
        ) : null}
      </YStack>
    );
  }, [intl, event, displayDetails]);

  const [savedPlaintext, setSavedPlaintext] = useState<string | null>(null);
  const isDMEvent = useMemo(
    () =>
      signType === ENostrSignType.signEvent &&
      Number(event?.kind) === EEventKind.DM,
    [signType, event],
  );
  useEffect(() => {
    if (isDMEvent && event?.content) {
      void backgroundApiProxy.serviceNostr
        .getEncryptedData(event?.content)
        .then((data) => {
          if (!data) {
            return;
          }
          if (data.plaintext) {
            setSavedPlaintext(data.plaintext);
          }
        });
    }
  }, [event, isDMEvent]);
  const renderEncryptSignEventPlaintext = useCallback(() => {
    if (isDMEvent && savedPlaintext && savedPlaintext.length > 0) {
      return (
        <YStack gap="$2">
          <SizableText>
            {intl.formatMessage({
              id: ETranslations.dapp_connect_nostr_plaintext,
            })}
            :
          </SizableText>
          <TextArea
            editable={false}
            numberOfLines={5}
            testID="d-app-connection-render-encrypt-sign-event-plaintext-textarea"
            value={savedPlaintext ?? ''}
          />
        </YStack>
      );
    }
    return null;
  }, [intl, savedPlaintext, isDMEvent]);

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
            title={title}
            subtitle={subtitle}
            origin={$sourceInfo?.origin ?? ''}
            urlSecurityInfo={urlSecurityInfo}
          >
            {isDecrypt ? (
              // The account of the request, which the answer is kept for.
              <DAppAccountListStandAloneItemReadonly
                accountId={accountId}
                networkId={networkId}
              />
            ) : (
              <DAppAccountListStandAloneItem readonly />
            )}
            {/* Content Start */}
            <YStack gap="$2">
              <SizableText>{eventKindText}</SizableText>
              <TextArea
                editable={false}
                numberOfLines={5}
                testID="d-app-connection-textarea"
                value={content}
              />
              {renderEncryptSignEventPlaintext()}
              {renderEventDetails()}
            </YStack>
            {signType === ENostrSignType.signEvent ||
            (isDecrypt && !unlockOnly) ? (
              <Checkbox
                testID="d-app-connection-checkbox"
                label={intl.formatMessage({
                  id: ETranslations.dapp_connect_do_not_ask_again,
                })}
                value={dontAskAgain}
                onChange={(checked) => setDontAskAgain(!!checked)}
              />
            ) : null}
            {/* Content End  */}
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

export default NostrSignEventModal;
