import { memo, useMemo, useState } from 'react';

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

import {
  SIGNATURE_CONFIRM_TRIGGER_PROPS,
  SignatureConfirmRow,
  SignatureConfirmValueText,
} from '../SignatureConfirmPage/SignatureConfirmRow';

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
  isSentOutsideRelay,
}: ITxConfirmHeaderRightProps & {
  // A custom RPC or an external wallet sends the transaction itself, so it never reaches the protected relay.
  isSentOutsideRelay?: boolean;
}) {
  const decodedTx = decodedTxs?.[0];

  if (!unsignedTxs || isSentOutsideRelay) return null;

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

function useMevProtectionLogoUri(provider: IMevProtectionProvider) {
  const theme = useThemeName();
  return theme === 'dark'
    ? provider.logoURIDark || provider.logoURI
    : provider.logoURI;
}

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

// What MEV protection does and who runs it, floating by the old page's header badge.
function MevProtectionInfo({
  provider,
  isInPlace,
}: {
  provider: IMevProtectionProvider;
  isInPlace?: boolean;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const imageUri = useMevProtectionLogoUri(provider);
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

const PROVIDER_LOGO_ROW_HEIGHT = 20;
// Blink's logo shape, kept until the logo loads and gives its own.
const PROVIDER_LOGO_ROW_RATIO = 2.6;

// The row's value names who protects the send. Protection is always on when the row shows, so a state word there
// ("Enabled") reads as a switch someone could turn off.
function MevProtectionProviderLogo({
  provider,
  isRowValue,
}: {
  provider: IMevProtectionProvider;
  isRowValue?: boolean;
}) {
  const imageUri = useMevProtectionLogoUri(provider);
  const [ratio, setRatio] = useState(PROVIDER_LOGO_ROW_RATIO);
  return (
    <Image
      width={PROVIDER_LOGO_ROW_HEIGHT * ratio}
      height={PROVIDER_LOGO_ROW_HEIGHT}
      resizeMode="contain"
      resizeWidth={PROVIDER_LOGO_ROW_HEIGHT * 4}
      recyclingKey={imageUri}
      source={{ uri: imageUri }}
      accessibilityLabel={provider.name}
      onLoad={({ source }) => {
        if (source.width > 0 && source.height > 0) {
          setRatio(source.width / source.height);
        }
      }}
      fallback={
        isRowValue ? (
          <SignatureConfirmValueText>{provider.name}</SignatureConfirmValueText>
        ) : (
          <SizableText size="$bodyMd">{provider.name}</SizableText>
        )
      }
    />
  );
}

// The new page's words for MEV protection (T2.5): what it does, then who runs it, as one quiet line. The row only shows
// when the send goes through the protected relay, so nothing here says when it doesn't. On a phone the row opens them in
// place of the request, under its own title; a wider screen floats them by the row.
export function TxMevProtectionInfo({
  provider,
  isInPlace,
}: {
  provider: IMevProtectionProvider;
  isInPlace?: boolean;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const isFloating = gtMd && !isInPlace;
  const body = (
    <YStack gap="$5">
      <SizableText size={isFloating ? '$bodyMd' : '$bodyLg'}>
        {intl.formatMessage({ id: ETranslations.mev_protection_desc })}
      </SizableText>
      <XStack alignItems="center" gap="$2">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_power_by })}
        </SizableText>
        <MevProtectionProviderLogo provider={provider} />
      </XStack>
    </YStack>
  );
  if (isInPlace) {
    // No room of its own below: the sheet's footer leaves the same room under every page without a button.
    return <YStack pt="$2">{body}</YStack>;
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

// The new page's row (T2.5): MEV protection and who provides it, its ⓘ opening what it is. The header's shield is
// SignGuard's now.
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
    ...SIGNATURE_CONFIRM_TRIGGER_PROPS,
    'aria-label': label,
    flexShrink: 0,
    alignItems: 'center' as const,
    gap: '$1' as const,
    // As tall as the row, so the ⓘ is easy to tap.
    my: '$-3' as const,
    py: '$3' as const,
  };
  const value = <MevProtectionProviderLogo provider={provider} isRowValue />;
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
          renderContent={<TxMevProtectionInfo provider={provider} />}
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
