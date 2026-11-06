import { memo, useMemo } from 'react';

import { find } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  HeaderButtonGroup,
  Icon,
  Image,
  Popover,
  SizableText,
  XStack,
  YStack,
  useMedia,
  useThemeName,
} from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { getNetworksSupportMevProtection } from '@onekeyhq/shared/src/config/presetNetworks';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IGasPayer } from '@onekeyhq/shared/types/fee';
import { privateSendProvider } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import { SignatureConfirmRow } from '../SignatureConfirmPage/SignatureConfirmRow';

const mevProtectionProviders = getNetworksSupportMevProtection();

const DEFAULT_IMAGE_HEIGHT = 40;
// Layout hint for the CDN resize (~3:1 logos at DEFAULT_IMAGE_HEIGHT).
const PROVIDER_LOGO_RESIZE_WIDTH = DEFAULT_IMAGE_HEIGHT * 4;

function isPrivateSendSwapInfo(swapInfo: IUnsignedTxPro['swapInfo']) {
  const buildResult = swapInfo?.swapBuildResData?.result;
  return (
    swapInfo?.protocol === EProtocolOfExchange.PRIVATE_SEND ||
    buildResult?.protocol === EProtocolOfExchange.PRIVATE_SEND ||
    buildResult?.info?.provider === privateSendProvider
  );
}

export type ITxConfirmHeaderRightProps = {
  decodedTxs: IDecodedTx[] | undefined;
  unsignedTxs: IUnsignedTxPro[] | undefined;
  effectiveFeePayer?: IGasPayer;
  txFeeInfoInit?: boolean;
};

export function getTxConfirmMevProtectionProvider({
  decodedTxs,
  unsignedTxs,
  effectiveFeePayer,
  txFeeInfoInit,
}: ITxConfirmHeaderRightProps) {
  const decodedTx = decodedTxs?.[0];

  if (!unsignedTxs) return null;

  // Wait until fee info is initialized before deciding on the badge.
  // `effectiveFeePayer` defaults to `'user'` and is only updated once the
  // async fee estimation completes, so rendering the badge earlier would
  // briefly show MEV for sponsored txs (and could leak the previous tx's
  // payer in queue mode). Hiding it until init avoids that flicker.
  if (!txFeeInfoInit) {
    return null;
  }

  // Hide the MEV badge whenever the fee is sponsored (gas account or BNB
  // gas-free / megafuel). Sponsored transactions are relayed through a
  // sponsor-bound RPC rather than the MEV-protected RPC, so the badge would
  // be misleading. Only user-paid transactions go through the MEV-protected
  // RPC and keep the badge.
  if (effectiveFeePayer === 'gasAccount' || effectiveFeePayer === 'megafuel') {
    return null;
  }

  const unsignedTx = unsignedTxs[0];
  if (!unsignedTx) {
    return null;
  }

  const swapTx = find(unsignedTxs, 'swapInfo');

  if (
    decodedTx?.payload?.privateSend ||
    isPrivateSendSwapInfo(swapTx?.swapInfo)
  ) {
    return null;
  }

  if (unsignedTx.disableMev) {
    return null;
  }

  if (decodedTx?.txDisplay?.mevProtectionProvider) {
    return decodedTx.txDisplay.mevProtectionProvider;
  }

  if (swapTx && swapTx.swapInfo) {
    let isBridge = false;

    try {
      isBridge =
        swapTx.swapInfo.sender.accountInfo.networkId !==
        swapTx.swapInfo.receiver.accountInfo.networkId;
    } catch (_e) {
      isBridge = false;
    }

    if (
      !isBridge &&
      mevProtectionProviders[swapTx.swapInfo.receiver.accountInfo.networkId]
    ) {
      return mevProtectionProviders[
        swapTx.swapInfo.receiver.accountInfo.networkId
      ];
    }
  }

  return null;
}

type IMevProtectionProvider = NonNullable<
  ReturnType<typeof getTxConfirmMevProtectionProvider>
>;

function useMevProtectionProvider({
  decodedTxs,
  unsignedTxs,
  effectiveFeePayer,
  txFeeInfoInit,
}: ITxConfirmHeaderRightProps) {
  return useMemo(
    () =>
      getTxConfirmMevProtectionProvider({
        decodedTxs,
        unsignedTxs,
        effectiveFeePayer,
        txFeeInfoInit,
      }),
    [decodedTxs, unsignedTxs, effectiveFeePayer, txFeeInfoInit],
  );
}

// What MEV protection does and who runs it: the header's badge and the new page's row open the same words, floating by
// what opened them; on a phone the row opens them in place of the request, under its own title.
export function MevProtectionInfo({
  provider,
  isInPlace,
}: {
  provider: IMevProtectionProvider;
  isInPlace?: boolean;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const theme = useThemeName();
  const imageUri =
    theme === 'dark'
      ? provider.logoURIDark || provider.logoURI
      : provider.logoURI;
  const isFloating = gtMd && !isInPlace;
  const body = (
    <YStack gap="$5">
      <SizableText size={isFloating ? '$bodyMd' : '$bodyLg'}>
        {intl.formatMessage({ id: ETranslations.mev_protection_desc })}
      </SizableText>
      <YStack gap="$2">
        <SizableText size={isFloating ? '$bodyMd' : '$bodyLg'}>
          {intl.formatMessage({ id: ETranslations.global_power_by })}
        </SizableText>
        {/* The logo box is fixed, so the first open never shows the
            logo squeezed into a square while its intrinsic size is
            still unknown; `contain` centers it in the box on every
            platform (OK-62097). */}
        <Image
          width="100%"
          height={DEFAULT_IMAGE_HEIGHT}
          resizeMode="contain"
          resizeWidth={PROVIDER_LOGO_RESIZE_WIDTH}
          recyclingKey={imageUri}
          source={{
            uri: imageUri,
          }}
        />
      </YStack>
      <SizableText
        size="$bodyMd"
        fontStyle="italic"
        color="$textSubdued"
        style={{
          fontStyle: 'italic',
        }}
      >
        {`*${intl.formatMessage({
          id: ETranslations.mev_protection_note,
        })}`}
      </SizableText>
    </YStack>
  );
  if (isInPlace) {
    return (
      <YStack pt="$2" pb="$5">
        {body}
      </YStack>
    );
  }
  return (
    <YStack p="$5" pt={gtMd ? '$5' : '$0'} gap="$2">
      {gtMd ? (
        <SizableText size="$headingMd">
          {intl.formatMessage({ id: ETranslations.mev_protection_label })}
        </SizableText>
      ) : null}
      {body}
    </YStack>
  );
}

// The new page's row (T2.5): MEV protection, on, its ⓘ opening what it is. The header's shield is SignGuard's now.
export function TxMevProtectionRow({
  provider,
  onOpenInfo,
}: {
  provider: ReturnType<typeof getTxConfirmMevProtectionProvider>;
  // Opens the words in place of the request, on a narrow screen (a phone's sheet); a wider one floats them by the row.
  onOpenInfo?: () => void;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  if (!provider) {
    return null;
  }
  const label = intl.formatMessage({ id: ETranslations.mev_protection_label });
  const triggerContent = (
    <>
      <SizableText size="$bodyMd" color="$textSubdued">
        {label}
      </SizableText>
      <Icon name="InfoCircleOutline" size="$4" color="$iconSubdued" />
    </>
  );
  const triggerProps = {
    role: 'button' as const,
    'aria-label': label,
    flexShrink: 0,
    alignItems: 'center' as const,
    gap: '$1' as const,
    // As tall as the row, so the ⓘ is easy to tap.
    my: '$-3' as const,
    py: '$3' as const,
    cursor: 'pointer',
    pressStyle: { opacity: 0.6 },
  };
  const value = (
    <SizableText size="$bodyMd">
      {intl.formatMessage({ id: ETranslations.global_enabled })}
    </SizableText>
  );
  if (onOpenInfo && !gtMd) {
    return (
      <SignatureConfirmRow
        label={
          <XStack {...triggerProps} onPress={onOpenInfo}>
            {triggerContent}
          </XStack>
        }
      >
        {value}
      </SignatureConfirmRow>
    );
  }
  return (
    <SignatureConfirmRow
      label={
        <Popover
          title={label}
          placement="bottom-start"
          renderTrigger={
            // eslint-disable-next-line props-checker/validator -- Popover injects the trigger handlers.
            <XStack {...triggerProps}>{triggerContent}</XStack>
          }
          renderContent={<MevProtectionInfo provider={provider} />}
        />
      }
    >
      {value}
    </SignatureConfirmRow>
  );
}

function TxConfirmHeaderRight(props: ITxConfirmHeaderRightProps) {
  const intl = useIntl();
  const mevProtectionProvider = useMevProtectionProvider(props);

  if (!mevProtectionProvider) {
    return null;
  }

  return (
    <HeaderButtonGroup>
      <Popover
        title={intl.formatMessage({ id: ETranslations.mev_protection_label })}
        renderTrigger={
          <Button
            testID="signature-confirm-ratio-btn"
            variant="tertiary"
            icon="ShieldCheckDoneSolid"
            iconColor="$iconSuccess"
            size="medium"
          >
            MEV
          </Button>
        }
        renderContent={<MevProtectionInfo provider={mevProtectionProvider} />}
      />
    </HeaderButtonGroup>
  );
}

export default memo(TxConfirmHeaderRight);
