import BigNumber from 'bignumber.js';

import { estimateTextWidthPx } from '@onekeyhq/components/src/forms/AutoSizeInput/amountInputTextUtils';
import { BRAND_FONT_SOURCE } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import type { INativeListTokenFallbackTheme } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import { TOKEN_ROW_CONTAINER_STYLE } from '@onekeyhq/kit/src/components/TokenListView/tokenListRowLayout';
import {
  MAX_DISPLAYED_TRANSFERS,
  formatIndexedHistoryTitle,
  formatTransferOverflowLabel,
  getHistoryApprovalDisplay,
} from '@onekeyhq/kit/src/components/TxAction/consts';
import { getTxActionTokenApproveInfo } from '@onekeyhq/kit/src/components/TxAction/TxActionTokenApprove';
import {
  buildPrivateSendDisplaySends,
  buildTransferChangeInfo,
  getTxActionTransferInfo,
  groupTransfersByToken,
} from '@onekeyhq/kit/src/components/TxAction/TxActionTransfer';
import { formatHistoryNumber } from '@onekeyhq/kit/src/utils/nativeListText';
import {
  resolvePrivacyChainTargetDisplay,
  toPrivacyChainLocalWalletDisplay,
} from '@onekeyhq/kit/src/utils/privacyChainEndpointLabel';
import type { IPrivacyChainLocalWalletSettings } from '@onekeyhq/kit/src/utils/privacyChainEndpointLabel';
import {
  formatMockMessage,
  getStarknetHistoryOperationTitle,
} from '@onekeyhq/kit/src/views/StarknetPrivacy/utils/starknetPrivacyUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { formatTime } from '@onekeyhq/shared/src/utils/dateUtils';
import { getHistoryTxDisplayStatus } from '@onekeyhq/shared/src/utils/historyUtils';
import {
  collectPrivacyChainOwnAddresses,
  getPrivacyChainPublicDisplayAddress,
} from '@onekeyhq/shared/src/utils/privacyChainDisplayUtils';
import { getDisplayedActions } from '@onekeyhq/shared/src/utils/txActionUtils';
import {
  TX_RISKY_LEVEL_MALICIOUS,
  TX_RISKY_LEVEL_SCAM,
  TX_RISKY_LEVEL_SPAM,
} from '@onekeyhq/shared/src/walletConnect/constant';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EKytRiskLevel } from '@onekeyhq/shared/types/kyt';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';
import type { IDecodedTxTransferInfo } from '@onekeyhq/shared/types/tx';

import type {
  ActivityRow,
  BadgeModel,
  LeadingVisual,
  ValueTextSegment,
} from '@onekeyfe/react-native-native-list';
import type { IntlShape } from 'react-intl';

// Kept for existing Home callers; the formatter lives with NativeList text helpers.
export { formatHistoryNumber };

export type IHistoryAmount = {
  key: string;
  text: string;
  textSegments?: readonly ValueTextSegment[];
  leading?: LeadingVisual;
  tone?: 'primary' | 'secondary' | 'positive' | 'negative';
  secondaryText?: string;
  secondaryTextSegments?: readonly ValueTextSegment[];
};

export type IHistoryNetworkBadge = {
  logoURI?: string;
  letter?: string;
  textColor?: string;
  backgroundColor?: string;
};

// `letter.size` is the circle the web history renderer draws: 40 for a single
// token, 24 inside a send/receive pair and 20 for a table amount.
function tokenVisual(
  uri?: string,
  isNFT?: boolean,
  letter?: {
    symbol?: string;
    size: number;
    theme?: INativeListTokenFallbackTheme;
  },
): LeadingVisual {
  const fallbackIcon = {
    name: isNFT ? 'ImageSquareWavesOutline' : 'CryptoCoinOutline',
  };
  return {
    kind: 'token',
    ...(uri ? { image: { uri, width: 40, height: 40 } } : {}),
    shape: isNFT ? 'rounded' : 'circle',
    ...(!isNFT && letter?.theme
      ? getNativeListTokenFallback({
          symbol: letter.symbol,
          size: letter.size,
          theme: letter.theme,
          fallbackIcon,
        })
      : { fallbackIcon }),
  };
}

function expandedAmounts({
  sends,
  receives,
  intl,
  currency,
  hideValue,
  tokenFallbackTheme,
}: {
  sends: IDecodedTxTransferInfo[];
  receives: IDecodedTxTransferInfo[];
  intl: IntlShape;
  currency: string;
  hideValue: boolean;
  tokenFallbackTheme?: INativeListTokenFallbackTheme;
}): IHistoryAmount[] {
  const transfers = [...sends, ...receives];
  const visibleCount =
    transfers.length > MAX_DISPLAYED_TRANSFERS + 1
      ? MAX_DISPLAYED_TRANSFERS
      : transfers.length;
  const result: IHistoryAmount[] = transfers
    .slice(0, visibleCount)
    .map((transfer, index) => {
      const receive = index >= sends.length;
      const fiat =
        transfer.price === undefined || transfer.price === null
          ? undefined
          : new BigNumber(transfer.amount)
              .abs()
              .times(transfer.price)
              .toFixed();
      return {
        key: `${index}:${transfer.tokenIdOnNetwork}`,
        ...formatHistoryNumber(`${receive ? '+' : '-'}${transfer.amount}`, {
          balance: true,
          symbol: transfer.isNFT ? transfer.name : transfer.symbol,
          hideValue,
          signs: true,
        }),
        leading: tokenVisual(transfer.icon, transfer.isNFT, {
          symbol: transfer.symbol,
          size: 20,
          theme: tokenFallbackTheme,
        }),
        tone: receive ? 'positive' : 'primary',
        secondaryText: fiat
          ? formatHistoryNumber(fiat, { currency, hideValue }).text
          : undefined,
        secondaryTextSegments: fiat
          ? formatHistoryNumber(fiat, { currency, hideValue }).textSegments
          : undefined,
      };
    });
  const overflow = transfers.slice(visibleCount);
  if (overflow.length)
    result.push({
      key: 'overflow',
      text: formatTransferOverflowLabel({
        count: overflow.length,
        isNFT: overflow.every((transfer) => transfer.isNFT),
        intl,
      }),
      tone: 'secondary',
      leading: { kind: 'icon', name: 'DotHorOutline' },
    });
  return result;
}

// Stacked rows send their second line (fiat, the sent side, the approved
// amount) as a secondary-tone entry, which only Web draws at 14/20. The iOS and
// Android renderers draw every entry as a 16/24 line plus a 2pt gap, which
// makes the amounts 6pt taller than the title and description beside them.
// There the second line goes in `secondaryText` instead, which they draw at
// 14/20; Web hides `secondaryText` in stacked rows.
function foldSecondaryAmount(amounts: IHistoryAmount[]): IHistoryAmount[] {
  const [primary, secondary, ...rest] = amounts;
  if (
    !primary ||
    secondary?.tone !== 'secondary' ||
    secondary.leading ||
    primary.secondaryText !== undefined ||
    rest.length
  )
    return amounts;
  return [
    {
      ...primary,
      secondaryText: secondary.text,
      secondaryTextSegments: secondary.textSegments,
    },
  ];
}

// NativeList uses BrandSans Regular 14 for descriptions and Medium 16 with
// tabular digits for amounts. Group the larger of the two font advances,
// rounded up to the next 1/25 em. Keep the bundled Inter fallback separate.
const receiptGlyphWidths = new Map<string, number>();

function iosReceiptTextWidth(text: string, fontSize: number) {
  if (!receiptGlyphWidths.size) {
    const groups: Record<number, string> =
      BRAND_FONT_SOURCE === 'fallback'
        ? {
            7: 'ijlI',
            8: ' :.,',
            10: 'frt',
            12: '1',
            14: 'ksxzJ¥₹',
            15: '7acenuvyFL•',
            16: '0235689bdghopqEPZ',
            17: '+4BKRSTX$€£₿',
            18: 'AVY',
            19: 'CDGHNU',
            20: 'OQ',
            21: 'w…',
            23: 'mM',
            25: 'W',
          }
        : {
            6: ' :.,ijl',
            7: 'I',
            9: '1J',
            10: 'frt•',
            12: 's',
            13: 'vxyz',
            14: '7ackFL',
            15: '2358ehnouETXZ$£',
            16: '+0469bdgpqBPRSY…¥₹₿',
            17: 'AKV',
            18: 'DHNU€',
            19: 'wCG',
            20: 'OQ',
            22: 'M',
            23: 'm',
            25: 'W',
          };
    for (const [units, glyphs] of Object.entries(groups)) {
      for (const glyph of glyphs) receiptGlyphWidths.set(glyph, Number(units));
    }
  }
  const tabularDigit = BRAND_FONT_SOURCE === 'fallback' ? 17 : 16;
  let units = 0;
  for (const glyph of text) {
    // Unknown symbols may use a wider system font, including emoji.
    units +=
      fontSize === 16 && glyph >= '0' && glyph <= '9'
        ? tabularDigit
        : (receiptGlyphWidths.get(glyph) ?? 50);
  }
  return Math.ceil((units * fontSize) / 25);
}

function buildHistoryActivityRowUnchecked({
  history,
  receiveHistory,
  getUnpricedTokenTitle,
  compactReceipt,
  receiptWidth,
  intl,
  tableLayout,
  isUTXO,
  localWallet,
  hideValue,
  currency,
  isAllNetworks,
  networkBadge,
  tokenFallbackTheme,
}: {
  history: IAccountHistoryTx;
  receiveHistory?: boolean;
  getUnpricedTokenTitle?: (id: string) => string | undefined;
  compactReceipt?: boolean;
  receiptWidth?: number;
  intl: IntlShape;
  tableLayout: boolean;
  isUTXO?: boolean;
  localWallet?: IPrivacyChainLocalWalletSettings;
  hideValue: boolean;
  currency: string;
  isAllNetworks?: boolean;
  networkBadge?: IHistoryNetworkBadge;
  // Inverse colors for a token's letter fallback (web lists only).
  tokenFallbackTheme?: INativeListTokenFallbackTheme;
}): {
  row: ActivityRow & {
    amounts: IHistoryAmount[];
    badges: BadgeModel[];
    presentation: 'stacked' | 'table';
  };
  address: string;
  /** Text of `row.description` in front of its address part; empty without one. */
  descriptionPrefix: string;
} {
  const decodedTx = history.decodedTx;
  const action = getDisplayedActions({ decodedTx })[0];
  const status = getHistoryTxDisplayStatus(history);
  const common = { action, decodedTx, intl, isUTXO };
  const label = (id: ETranslations) => intl.formatMessage({ id });
  let title = '';
  let address = '';
  let shieldedTargetLabel = '';
  let leading: LeadingVisual = { kind: 'icon', name: 'Document2Outline' };
  let amounts: IHistoryAmount[] = [];
  let secondaryLeading: LeadingVisual | undefined;
  let icon = 'Document2Outline';
  const badges: BadgeModel[] = [];
  let unpricedTokenTitle: string | undefined;
  const unpriced =
    receiveHistory &&
    action.assetTransfer?.receives.some(
      (asset) => !new BigNumber(asset.price ?? 0).gt(0),
    );
  if (action.type === EDecodedTxActionType.ASSET_TRANSFER) {
    const info = getTxActionTransferInfo(common);
    const privateSend =
      decodedTx.payload?.type === EOnChainHistoryTxType.PrivateSend;
    let sends = privateSend
      ? buildPrivateSendDisplaySends({
          decodedTx,
          sends: info.sends,
          isIndexedHistory: history.isLocalCreated === false,
          networkLogoURI: decodedTx.networkLogoURI,
        })
      : info.sends;
    let receives = info.receives;
    address = privateSend
      ? (decodedTx.payload?.privateSend?.originalRecipient ?? '')
      : info.transferTarget;
    if (!privateSend && localWallet && info.transferTargetIsCount) {
      address = '';
      shieldedTargetLabel = info.transferTarget;
    } else if (!privateSend && localWallet) {
      const target = resolvePrivacyChainTargetDisplay({
        intl,
        localWallet: toPrivacyChainLocalWalletDisplay(localWallet),
        address: info.transferTarget,
        shielded: info.transferTargetShielded,
        side: info.transferTargetSide,
        ownAddresses: collectPrivacyChainOwnAddresses({
          owner: decodedTx.owner,
          transfer: action.assetTransfer,
        }),
      });
      address = target?.address ?? '';
      shieldedTargetLabel = target?.address ? '' : (target?.poolLabel ?? '');
    } else if (localWallet) {
      address = getPrivacyChainPublicDisplayAddress({
        publicAddressPattern: localWallet.publicAddressPattern,
        address,
      });
    }
    const bothDirections = sends.length > 0 && receives.length > 0;
    const sendOnly =
      privateSend ||
      (sends.length > 0 && receives.length === 0) ||
      (bothDirections &&
        isUTXO &&
        decodedTx.payload?.type === EOnChainHistoryTxType.Send);
    const receiveOnly =
      !privateSend &&
      ((!sends.length && receives.length > 0) ||
        (bothDirections &&
          isUTXO &&
          decodedTx.payload?.type === EOnChainHistoryTxType.Receive));
    title = info.label;
    if (sendOnly) {
      title = label(
        privateSend
          ? ETranslations.private_send_private_send
          : ETranslations.global_send,
      );
      icon = 'ArrowTopOutline';
      leading = tokenVisual(
        info.sendNFTIcon || info.sendTokenIcon,
        !!info.sendNFTIcon,
        { symbol: info.sendTokenSymbol, size: 40, theme: tokenFallbackTheme },
      );
    } else if (receiveOnly) {
      title = label(ETranslations.global_receive);
      icon = 'ArrowBottomOutline';
      leading = tokenVisual(
        info.receiveNFTIcon || info.receiveTokenIcon,
        !!info.receiveNFTIcon,
        {
          symbol: info.receiveTokenSymbol,
          size: 40,
          theme: tokenFallbackTheme,
        },
      );
    } else {
      leading = tokenVisual(
        info.sendNFTIcon || info.sendTokenIcon,
        !!(info.sendNFTIcon || info.receiveNFTIcon),
        { symbol: info.sendTokenSymbol, size: 24, theme: tokenFallbackTheme },
      );
      secondaryLeading = tokenVisual(
        info.receiveNFTIcon || info.receiveTokenIcon,
        !!(info.sendNFTIcon || info.receiveNFTIcon),
        {
          symbol: info.receiveTokenSymbol,
          size: 24,
          theme: tokenFallbackTheme,
        },
      );
    }
    if (tableLayout) {
      if (sendOnly) receives = [];
      if (receiveOnly) sends = [];
      sends = groupTransfersByToken(sends);
      receives = groupTransfersByToken(receives);
      if (
        isUTXO &&
        !privateSend &&
        info.sends.length > 0 &&
        info.receives.length > 0
      ) {
        if (sendOnly && sends.length === 1)
          sends = [
            {
              ...sends[0],
              amount: new BigNumber(decodedTx.nativeAmount ?? 0)
                .abs()
                .toFixed(),
            },
          ];
        if (receiveOnly && receives.length === 1)
          receives = [
            {
              ...receives[0],
              amount: new BigNumber(decodedTx.nativeAmount ?? 0)
                .abs()
                .toFixed(),
            },
          ];
      }
      amounts = expandedAmounts({
        sends,
        receives,
        intl,
        currency,
        hideValue,
        tokenFallbackTheme,
      });
    } else {
      const makeChange = (
        transfers: IDecodedTxTransferInfo[],
        receive: boolean,
      ) =>
        buildTransferChangeInfo({
          transfers,
          changePrefix: receive ? '+' : '-',
          intl,
          ...(isUTXO &&
          !privateSend &&
          info.sends.length &&
          info.receives.length
            ? { isUTXO, nativeAmount: decodedTx.nativeAmount }
            : {}),
        });
      const primary = makeChange(sendOnly ? sends : receives, !sendOnly);
      // A summary across different assets has no single contract to verify.
      if (receiveOnly && unpriced && getUnpricedTokenTitle) {
        const asset = receives[0];
        if (
          asset.tokenIdOnNetwork &&
          !asset.isNative &&
          !asset.isNFT &&
          receives.every(
            (item) => item.tokenIdOnNetwork === asset.tokenIdOnNetwork,
          )
        ) {
          unpricedTokenTitle = getUnpricedTokenTitle(asset.tokenIdOnNetwork);
        }
      }
      amounts.push({
        key: 'primary',
        ...formatHistoryNumber(primary.change, {
          balance: !!primary.change,
          symbol: primary.changeSymbol,
          signs: true,
          hideValue,
        }),
        tone: primary.change.includes('+') ? 'positive' : 'primary',
      });
      if (sendOnly || receiveOnly) {
        amounts.push({
          key: 'secondary',
          ...(unpriced && primary.changeSymbol
            ? { text: label(ETranslations.wallet_price_unavailable) }
            : formatHistoryNumber(primary.changeDescription, {
                currency,
                hideValue,
              })),
          tone: 'secondary',
        });
      } else {
        const secondary = makeChange(sends, false);
        amounts.push({
          key: 'secondary',
          ...formatHistoryNumber(secondary.change, {
            balance: !!secondary.changeSymbol,
            symbol: secondary.changeSymbol,
            currency: secondary.changeSymbol ? '' : currency,
            signs: !!secondary.changeSymbol,
            hideValue,
          }),
          tone: 'secondary',
        });
      }
    }
    if (!privateSend && decodedTx.actions[0]?.assetTransfer?.isInternalSwap)
      icon = 'SwitchHorOutline';
    else if (
      !privateSend &&
      decodedTx.actions[0]?.assetTransfer?.isInternalStaking
    )
      icon = 'CoinsOutline';
    // A local-wallet row's server label describes the wrong side; as in
    // TxActionTransfer, it never overrides Send/Receive.
    if (privateSend) title = label(ETranslations.private_send_private_send);
    else if (
      decodedTx.status !== EDecodedTxStatus.Pending &&
      info.label &&
      !localWallet
    ) {
      title =
        formatIndexedHistoryTitle({
          history,
          action,
          intl,
          directionTitle: sendOnly || receiveOnly ? title : undefined,
        }) ?? info.label;
    }
    if (!info.label && decodedTx.actions[0]?.assetTransfer?.isInternalSwap)
      title = label(ETranslations.global_swap);
    else if (
      !info.label &&
      decodedTx.actions[0]?.assetTransfer?.isInternalStaking
    )
      title = decodedTx.actions[0].assetTransfer.internalStakingLabel ?? '';
  } else if (action.type === EDecodedTxActionType.TOKEN_APPROVE) {
    const info = getTxActionTokenApproveInfo(common);
    const {
      increase,
      revoke,
      title: approvalTitle,
    } = getHistoryApprovalDisplay(action.tokenApprove, intl);
    const unlimited =
      info.approveIsMax ||
      (increase && !new BigNumber(info.approveAmount).isFinite());
    const approvalLabel =
      history.isLocalCreated === false &&
      decodedTx.payload?.type === EOnChainHistoryTxType.Approve &&
      decodedTx.payload.label === info.approveLabel
        ? undefined
        : info.approveLabel;
    title = approvalLabel || approvalTitle;
    address = info.approveSpender;
    // Table rows draw the approval token as a 20px amount icon.
    leading = tokenVisual(info.approveIcon, false, {
      symbol: info.approveSymbol,
      size: tableLayout ? 20 : 40,
      theme: tokenFallbackTheme,
    });
    icon = revoke ? 'ShieldCheckDoneOutline' : 'UnlockedOutline';
    let value: Pick<IHistoryAmount, 'text' | 'textSegments'>;
    if (unlimited) {
      const unlimitedText = label(
        ETranslations.swap_page_provider_approve_amount_un_limit,
      );
      if (tableLayout) {
        value = { text: `${unlimitedText} ${info.approveSymbol}`.trimEnd() };
      } else if (hideValue) {
        value = { text: `**** ${info.approveSymbol}`.trimEnd() };
      } else {
        value = { text: unlimitedText };
      }
    } else {
      value = formatHistoryNumber(info.approveAmount, {
        balance: true,
        symbol: info.approveSymbol,
        hideValue,
      });
    }
    if (increase && !unlimited) {
      value.text = `+${value.text}`;
      if (value.textSegments)
        value.textSegments = [{ text: '+' }, ...value.textSegments];
    }
    if (tableLayout) {
      if (!revoke) amounts = [{ key: 'approval', ...value, leading }];
    } else
      amounts = [
        { key: 'name', text: info.approveName },
        { key: 'approval', ...value, tone: 'secondary' },
      ];
  } else {
    const functionCall = action.functionCall;
    const unknown = action.unknownAction;
    title =
      formatIndexedHistoryTitle({ history, action, intl }) ??
      (functionCall
        ? (functionCall.functionName ?? '')
        : unknown?.label ||
          label(ETranslations.transaction__contract_interaction));
    address = functionCall ? (functionCall.to ?? '') : (unknown?.to ?? '');
    leading = {
      kind: 'token',
      image:
        functionCall?.icon || unknown?.icon
          ? {
              uri: functionCall?.icon || unknown?.icon || '',
              width: 40,
              height: 40,
            }
          : undefined,
      fallbackIcon: { name: 'Document2Outline' },
    };
  }
  if (tableLayout) leading = { kind: 'token', fallbackIcon: { name: icon } };
  const badgeLogoURI = decodedTx.networkLogoURI || networkBadge?.logoURI;
  const withNetworkBadge = (visual: LeadingVisual): LeadingVisual => {
    if (!isAllNetworks || visual.kind !== 'token') return visual;
    if (badgeLogoURI)
      return {
        ...visual,
        networkImage: { uri: badgeLogoURI, width: 16, height: 16 },
      };
    if (networkBadge?.letter)
      return {
        ...visual,
        // NativeList cannot mount NetworkAvatar; its text overlay preserves
        // the initial used for custom networks without a logo.
        overlays: [
          ...(visual.overlays ?? []),
          {
            position: 'bottomRight',
            size: 16,
            text: networkBadge.letter,
            tintColor: networkBadge.textColor,
            backgroundColor: networkBadge.backgroundColor,
          },
        ],
      };
    return visual;
  };
  leading = withNetworkBadge(leading);
  if (secondaryLeading) secondaryLeading = withNetworkBadge(secondaryLeading);
  if (history.replacedType && status === EDecodedTxStatus.Pending)
    badges.push({
      key: 'replacement',
      text: label(
        history.replacedType === EReplaceTxType.SpeedUp
          ? ETranslations.global_sped_up
          : ETranslations.global_cancelling,
      ),
      tone: 'info',
    });
  if (status === EDecodedTxStatus.Failed || status === EDecodedTxStatus.Dropped)
    badges.push({
      key: 'failed',
      text: label(ETranslations.global_failed),
      tone: 'danger',
    });
  const risk = decodedTx.riskyLevel;
  if (risk === TX_RISKY_LEVEL_SPAM)
    badges.push({
      key: 'risk',
      text: label(ETranslations.global_spam),
      tone: 'neutral',
    });
  if (risk === TX_RISKY_LEVEL_MALICIOUS)
    badges.push({
      key: 'risk',
      text: label(ETranslations.global_malicious),
      tone: 'warning',
    });
  if (risk === TX_RISKY_LEVEL_SCAM)
    badges.push({
      key: 'risk',
      text: label(ETranslations.global_scam),
      tone: 'danger',
    });
  if (
    action.type === EDecodedTxActionType.ASSET_TRANSFER &&
    !accountUtils.isWatchingAccount({ accountId: decodedTx.accountId })
  ) {
    if (decodedTx.kytRiskLevel === EKytRiskLevel.Severe)
      badges.push({
        key: 'kyt',
        text: label(ETranslations.kyt_severe_risk__title),
        tone: 'danger',
      });
    if (decodedTx.kytRiskLevel === EKytRiskLevel.High)
      badges.push({
        key: 'kyt',
        text: label(ETranslations.kyt_high_risk__title),
        tone: 'warning',
      });
  }
  const isStarknetReceiveOnly =
    action.type === EDecodedTxActionType.ASSET_TRANSFER &&
    (action.assetTransfer?.sends.length ?? 0) === 0 &&
    (action.assetTransfer?.receives.length ?? 0) > 0;
  const operation = getStarknetHistoryOperationTitle(decodedTx.extraInfo, {
    isReceive: isStarknetReceiveOnly,
  });
  if (operation) {
    title = formatMockMessage(intl, operation);
  }
  if (receiveHistory) {
    // A receipt has one presentation regardless of the section it is in.
    // Amount segments are rendered instead of plain text on native.
    const pending = status === EDecodedTxStatus.Pending;
    const risky = badges.some(({ key }) => key === 'risk' || key === 'kyt');
    if (pending) {
      title = label(ETranslations.global_confirming);
      amounts = amounts.map((amount) =>
        amount.tone === 'positive'
          ? {
              ...amount,
              tone: 'primary',
              text: amount.text.replace(/^\+/, ''),
              textSegments: amount.textSegments?.map((part, index) =>
                index === 0
                  ? { ...part, text: part.text.replace(/^\+/, '') }
                  : part,
              ),
            }
          : amount,
      );
    } else {
      if (risky) title = label(ETranslations.global_receive);
      else if (status === EDecodedTxStatus.Confirmed)
        title =
          unpricedTokenTitle ??
          label(ETranslations.prime_payment_confirmed__label);
      if (risky || unpriced) {
        amounts = amounts.map((amount) =>
          amount.tone === 'positive' ? { ...amount, tone: 'primary' } : amount,
        );
      }
    }
  }
  const time = decodedTx.updatedAt ?? decodedTx.createdAt;
  let shortAddress =
    accountUtils.shortenAddress({ address }) || shieldedTargetLabel;
  const timeText =
    time && (receiveHistory || tableLayout || !shortAddress)
      ? formatTime(new Date(time), {
          hideSeconds: !receiveHistory,
          hideMilliseconds: true,
        })
      : '';
  let titleLines: 1 | 2 | 3 =
    receiveHistory && status === EDecodedTxStatus.Pending ? 2 : 1;
  let titleFontSize = tableLayout ? 14 : 16;
  let separateAddress = false;
  const androidReceipt =
    receiveHistory && platformEnv.isNativeAndroid && !tableLayout;
  const iosReceipt =
    receiveHistory && compactReceipt && platformEnv.isNativeIOS && !tableLayout;
  const width = receiptWidth || 350;
  const contentWidth = width - 2 * 20;
  const measureWidth = iosReceipt ? iosReceiptTextWidth : estimateTextWidthPx;
  // The native stacked list caps the amount column at half the content
  // width, even when the identity column only contains a short time.
  const primaryWidth =
    receiveHistory && compactReceipt
      ? measureWidth(amounts[0]?.text ?? '', 16)
      : 0;
  const wrapAmount = iosReceipt && primaryWidth > contentWidth / 2;
  if (receiveHistory && compactReceipt && address) {
    const body = address.slice(accountUtils.getAddressPrefix(address).length);
    // NativeListScale shrinks the default 40dp icon and both 12dp gaps
    // below 400dp on Android. Explicit padding and font sizes stay unscaled.
    const leadingWidth =
      (40 + 2 * 12) * (androidReceipt && width < 400 ? 0.9 : 1);
    const available =
      contentWidth -
      leadingWidth -
      (iosReceipt ? 0 : 18) -
      Math.max(primaryWidth, measureWidth(amounts[1]?.text ?? '', 14));
    const shorten = (head: number) =>
      body.length > head + 4
        ? `${body.slice(0, head)}…${body.slice(-4)}`
        : body;
    const fits = (id: string) =>
      measureWidth(`${timeText} • ${id}`, 14) <= available;
    shortAddress = width > 350 && fits(shorten(6)) ? shorten(6) : shorten(4);
    // The description is a single actionable line. Keep the complete time
    // in the multiline title slot when the address needs its own line.
    separateAddress = !!timeText && !fits(shortAddress);
    if (separateAddress) {
      titleLines = titleLines === 2 ? 3 : 2;
      // A long translated status must still fit above the time.
      if (width < 390 && estimateTextWidthPx(title, 16) > 90) {
        titleFontSize = 12;
      }
      title = `${title}\n${timeText}`;
    }
  }
  // The address part opens the address sheet, the time in front of it does
  // not. NativeList is told where that part starts (`descriptionActionStart`)
  // and never reads it out of the string, so the boundary is kept here.
  const descriptionPrefix =
    !separateAddress && timeText && shortAddress ? `${timeText} • ` : '';
  const description = `${descriptionPrefix}${shortAddress || timeText}`;
  const nativeStacked = platformEnv.isNative && !tableLayout;
  const verticalPadding = nativeStacked ? 8 : 12;
  const titleLineHeight = tableLayout ? 20 : 24;
  const descriptionLineHeight = 20;
  return {
    address,
    descriptionPrefix,
    row: {
      key: history.id,
      type: 'activity',
      leading,
      secondaryLeading: tableLayout ? undefined : secondaryLeading,
      title,
      description,
      amounts: nativeStacked ? foldSecondaryAmount(amounts) : amounts,
      badges,
      presentation: tableLayout ? 'table' : 'stacked',
      opacity:
        risk === TX_RISKY_LEVEL_MALICIOUS || risk === TX_RISKY_LEVEL_SCAM
          ? 0.5
          : 1,
      separator: false,
      // Android scales automatic heights on narrow screens. On iOS the
      // left column may stay short while the amount needs a second line.
      ...((androidReceipt && compactReceipt) || (wrapAmount && !separateAddress)
        ? {
            heightRounding: 'nearest',
            height:
              verticalPadding * 2 +
              Math.max(titleLines, wrapAmount ? 2 : 1) * titleLineHeight +
              descriptionLineHeight,
          }
        : {}),
      style: {
        container: TOKEN_ROW_CONTAINER_STYLE,
        horizontalPadding: 12,
        // Stacked iOS and Android rows match the Spot token rows (8 + 44 + 8
        // = 60pt); native table rows (wide iPads) keep their 12. Web history
        // rows pad themselves and ignore this.
        verticalPadding,
        lineGap: tableLayout ? 4 : 0,
        title: {
          fontSize: titleFontSize,
          lineHeight: titleLineHeight,
          fontWeight: 'medium',
          lines: titleLines,
        },
        description: {
          fontSize: 14,
          lineHeight: descriptionLineHeight,
          lines: 1,
        },
        // Native renderers center glyphs only in lines given an explicit
        // height. The title and description have one; without it the amounts
        // sit about 2pt lower than the text beside them.
        ...(nativeStacked || separateAddress
          ? {
              // Android scales unspecified font sizes with system text size.
              // Match the explicit sizes on the other side of a receipt.
              primaryAmount:
                separateAddress || wrapAmount
                  ? { lineHeight: 24, fontSize: 14, lines: 2 }
                  : {
                      lineHeight: 24,
                      ...(androidReceipt ? { fontSize: 16 } : {}),
                    },
              secondaryAmount: {
                lineHeight: 20,
                ...(androidReceipt ? { fontSize: 14 } : {}),
              },
            }
          : {}),
      },
    },
  };
}

// Match the existing per-row error boundary: one malformed transaction must not
// prevent the rest of the history from rendering.
export function buildHistoryActivityRow(
  params: Parameters<typeof buildHistoryActivityRowUnchecked>[0],
): ReturnType<typeof buildHistoryActivityRowUnchecked> {
  try {
    return buildHistoryActivityRowUnchecked(params);
  } catch (error) {
    return {
      address: '',
      descriptionPrefix: '',
      row: {
        type: 'activity',
        key: params.history.id,
        leading: { kind: 'icon', name: 'Document2Outline' },
        title: error instanceof Error ? error.message : String(error),
        disabled: true,
        amounts: [],
        badges: [],
        presentation: params.tableLayout ? 'table' : 'stacked',
      },
    };
  }
}
