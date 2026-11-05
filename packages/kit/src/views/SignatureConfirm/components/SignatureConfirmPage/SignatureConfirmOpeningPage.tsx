import { useIntl } from 'react-intl';

import { Page, Skeleton, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  ConfirmModalSizeProvider,
  useConfirmModalFooterProps,
  useConfirmModalSize,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
  useConfirmSheetHardwareCap,
  useConfirmSheetScrollProps,
} from '../ConfirmSheet/ConfirmSheetHeight';

import {
  SIGNATURE_CONFIRM_LOADING_HEADER,
  SignatureConfirmHeaderTitle,
} from './SignatureConfirmHeaderTitle';
import { SignatureConfirmPageBody } from './SignatureConfirmPageBody';
import { SignatureConfirmRow } from './SignatureConfirmRow';
import { SignGuardConfirmButton } from './SignGuardButton';
import { SignGuardPushTitle } from './SignGuardPush';

import type {
  ISignatureConfirmPageKind,
  ISignatureConfirmPageModel,
} from '../../pageModel/signatureConfirmPageModel';

const noop = () => {};

// The network fee's row as the confirmation draws it while the fee is estimated.
function OpeningFeeRow() {
  const intl = useIntl();
  return (
    <YStack>
      <SignatureConfirmRow
        label={intl.formatMessage({
          id: ETranslations.swap_history_detail_network_fee,
        })}
      >
        <Skeleton width={120} height="$3" radius={8} />
      </SignatureConfirmRow>
    </YStack>
  );
}

function OpeningFooter() {
  const intl = useIntl();
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  const confirmModalFooterProps = useConfirmModalFooterProps(true);
  return (
    <Page.Footer disableKeyboardAnimation safeAreaBottomMode="content">
      <Page.FooterActions
        {...confirmSheetFooterProps}
        confirmButton={
          <SignGuardConfirmButton
            label={intl.formatMessage({ id: ETranslations.global_confirm })}
            isChecking
            isLoading
            isPastCheckLimit={false}
            isNothingFound={false}
            isSending={false}
            isBlocked={false}
            onConfirm={noop}
          />
        }
        $gtMd={{ flexDirection: 'row', alignItems: 'flex-end' }}
        {...confirmModalFooterProps}
      >
        <ConfirmSheetFooterCurtain />
      </Page.FooterActions>
    </Page.Footer>
  );
}

// The page a site's request lands on while the wallet reads it, with the new layout: the confirmation's own skeleton
// (S1.1), measured as the confirmation measures itself, so the sheet or the modal opens at the skeleton's height and the
// confirmation takes over in place. The wallet's own send opens on what its form knew instead (S1.3).
export function SignatureConfirmOpeningPage({
  kind,
  accountId,
  networkId,
  requestId,
  model,
  title,
  onClose,
  testID,
}: {
  kind: ISignatureConfirmPageKind;
  accountId: string;
  networkId: string;
  requestId?: string | number;
  model?: ISignatureConfirmPageModel;
  title?: string;
  onClose: () => void;
  testID?: string;
}) {
  const confirmSheetScrollProps = useConfirmSheetScrollProps();
  useConfirmSheetHardwareCap(accountId);
  const confirmModal = useConfirmModalSize(true, {
    requestId,
    isOpening: true,
  });
  return (
    <ConfirmModalSizeProvider value={confirmModal.contextValue}>
      <Page
        scrollEnabled
        scrollProps={confirmSheetScrollProps ?? confirmModal.scrollProps}
        onClose={onClose}
        safeAreaEnabled
        testID={testID}
      >
        <Page.Header
          {...(title
            ? {
                title,
                // The confirmation's own title, so it stays put when the confirmation takes over.
                headerTitle: () => (
                  <SignGuardPushTitle
                    depth={0}
                    request={
                      <SignatureConfirmHeaderTitle
                        title={title}
                        siteState="none"
                      />
                    }
                    details={null}
                  />
                ),
                headerTitleAlign: 'center' as const,
              }
            : SIGNATURE_CONFIRM_LOADING_HEADER)}
          {...confirmModal.headerProps}
        />
        <Page.Body px="$5">
          <SignatureConfirmPageBody
            model={model}
            kind={kind}
            accountId={accountId}
            networkId={networkId}
            renderFee={model ? () => <OpeningFeeRow /> : undefined}
          />
        </Page.Body>
        <OpeningFooter />
      </Page>
    </ConfirmModalSizeProvider>
  );
}
