import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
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

import { SIGNATURE_CONFIRM_LOADING_HEADER } from './SignatureConfirmHeaderTitle';
import { SignatureConfirmPageBody } from './SignatureConfirmPageBody';
import { SignGuardConfirmButton } from './SignGuardButton';

import type { ISignatureConfirmPageKind } from '../../pageModel/signatureConfirmPageModel';

const noop = () => {};

function OpeningFooter({ isInternalRequest }: { isInternalRequest?: boolean }) {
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
            isInternalRequest={isInternalRequest}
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
// (S1.1), measured as the confirmation measures itself, so the phone's sheet opens at the skeleton's height and the
// confirmation takes over in place.
export function SignatureConfirmOpeningPage({
  kind,
  accountId,
  networkId,
  onClose,
  testID,
  isInternalRequest,
}: {
  kind: ISignatureConfirmPageKind;
  accountId: string;
  networkId: string;
  onClose: () => void;
  testID?: string;
  // The wallet's own request (a swap) has no site to check: its button only waits for it to load.
  isInternalRequest?: boolean;
}) {
  const confirmSheetScrollProps = useConfirmSheetScrollProps();
  useConfirmSheetHardwareCap(accountId);
  const confirmModal = useConfirmModalSize(true);
  return (
    <ConfirmModalSizeProvider value={confirmModal.contextValue}>
      <Page
        scrollEnabled
        scrollProps={confirmSheetScrollProps}
        onClose={onClose}
        safeAreaEnabled
        testID={testID}
      >
        <Page.Header
          {...SIGNATURE_CONFIRM_LOADING_HEADER}
          {...confirmModal.headerProps}
        />
        <Page.Body px="$5" pt="$4">
          <SignatureConfirmPageBody
            kind={kind}
            accountId={accountId}
            networkId={networkId}
          />
        </Page.Body>
        <OpeningFooter isInternalRequest={isInternalRequest} />
      </Page>
    </ConfirmModalSizeProvider>
  );
}
