import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  ConfirmFooterBox,
  ConfirmFooterProvider,
  ConfirmFooterRoom,
  useConfirmFooterOverProps,
} from '../ConfirmSheet/ConfirmFooterRoom';
import {
  ConfirmModalSizeProvider,
  useConfirmModalFooterProps,
  useConfirmModalSize,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
  useConfirmSheetHardwareCap,
  useConfirmSheetScrollProps,
} from '../ConfirmSheet/ConfirmSheetHeight';

import { SIGNATURE_CONFIRM_LOADING_HEADER } from './SignatureConfirmHeaderTitle';
import { SignatureConfirmPageBody } from './SignatureConfirmPageBody';
import { getSignGuardCardTop } from './signGuardCard';
import { SignGuardFooter, useSignGuardFooter } from './SignGuardFooter';

import type { ISignatureConfirmPageKind } from '../../pageModel/signatureConfirmPageModel';

const noop = () => {};

function OpeningFooter({ isInternalRequest }: { isInternalRequest?: boolean }) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  const confirmModalFooterProps = useConfirmModalFooterProps(true);
  const confirmFooterOverProps = useConfirmFooterOverProps();
  const state = useSignGuardFooter({
    verdict: undefined,
    isPending: true,
    isLoading: true,
    requestKey: '',
    isInFront: true,
  });
  return (
    <Page.Footer disableKeyboardAnimation safeAreaBottomMode="content">
      <Page.FooterActions
        {...confirmSheetFooterProps}
        confirmButton={
          <SignGuardFooter
            state={state}
            label={intl.formatMessage({ id: ETranslations.global_confirm })}
            isInternalRequest={isInternalRequest}
            isSending={false}
            isBlocked={false}
            isTicked={false}
            tickTestID=""
            onTick={noop}
            onConfirm={noop}
            onReject={noop}
          />
        }
        $gtMd={{ flexDirection: 'row', alignItems: 'flex-end' }}
        {...confirmModalFooterProps}
        {...confirmFooterOverProps}
      >
        <ConfirmFooterBox
          page="request"
          isCard={false}
          isGrowing={false}
          cardTop={getSignGuardCardTop(isWide)}
          isAboutRow={false}
        />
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
      <ConfirmFooterProvider isEnabled>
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
            <ConfirmFooterRoom page="request" />
          </Page.Body>
          <OpeningFooter isInternalRequest={isInternalRequest} />
        </Page>
      </ConfirmFooterProvider>
    </ConfirmModalSizeProvider>
  );
}
