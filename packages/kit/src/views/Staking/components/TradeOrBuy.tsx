import type { ReactElement } from 'react';
import { useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, XStack } from '@onekeyhq/components';
import type { IXStackProps } from '@onekeyhq/components';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import ActionBuy from '../../AssetDetails/pages/TokenDetails/ActionBuy';
import { HomeTokenListProviderMirror } from '../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { useHandleSwap } from '../hooks/useHandleSwap';

// Default-disabled swap capability. Used both as the pre-resolve state (so an
// unsupported network never flashes an enabled Trade button) and as the
// error-degrade fallback.
const defaultSwapConfig = {
  isSupportSwap: false,
  isSupportCrossChain: false,
};

type IFundingActionGuard = {
  isCurrent: () => boolean;
  verifyCurrent: () => Promise<boolean>;
  importAccountKey?: string;
  walletId: string;
  walletType?: string;
};

function BasicTradeOrBuy({
  token,
  accountId,
  networkId,
  containerStyle,
  actionGuard,
  receiveAction,
}: {
  token: IToken;
  accountId: string;
  networkId: string;
  containerStyle?: IXStackProps;
  actionGuard?: IFundingActionGuard;
  receiveAction?: ReactElement;
}) {
  const {
    activeAccount: { wallet },
  } = useActiveAccount({ num: 0 });
  const networkIdsMap = getNetworkIdsMap();
  const intl = useIntl();
  const { handleSwap } = useHandleSwap();
  const fundingSwapPending = useRef(false);

  const handleOnSwap = useCallback(async () => {
    if (actionGuard && fundingSwapPending.current) return;
    if (actionGuard) fundingSwapPending.current = true;
    try {
      await handleSwap({ token, networkId, ...actionGuard });
    } finally {
      if (actionGuard) fundingSwapPending.current = false;
    }
  }, [actionGuard, handleSwap, token, networkId]);

  // Whether trade is available on this network. Some networks (e.g. Katana) are
  // not swap-supported yet, so the "Trade" button must not route to an empty
  // swap page. Earn's Trade flow is cross-chain by design (e.g. BTC/APT import
  // ETH-mainnet tokens), so — like Borrow's BorrowSwapOrBridge — a network
  // counts as usable when EITHER same-chain swap OR cross-chain is supported.
  // Default-disabled while resolving (no enabled→disabled flash for unsupported
  // networks); on request failure `undefinedResultIfError` degrades to the
  // default (disabled) without throwing, and revalidateOnFocus/Reconnect retries
  // so a transient network error doesn't leave the button permanently disabled.
  const { result: swapConfig = defaultSwapConfig } = usePromiseResult(
    () => backgroundApiProxy.serviceSwap.checkSupportSwap({ networkId }),
    [networkId],
    {
      initResult: defaultSwapConfig,
      undefinedResultIfError: true,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  const isSwapUnsupported = !(
    swapConfig.isSupportSwap || swapConfig.isSupportCrossChain
  );

  const isHiddenComponent = networkId === networkIdsMap.cosmoshub;

  if (isHiddenComponent && !receiveAction) {
    return null;
  }

  return (
    <XStack ai="center" jc="space-between" pt="$5" {...containerStyle}>
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage(
          { id: ETranslations.earn_not_enough_token },
          { token: token.symbol },
        )}
      </SizableText>
      <XStack
        gap="$2"
        {...(receiveAction
          ? {
              flexShrink: 1,
              flexWrap: 'wrap' as const,
              jc: 'flex-end' as const,
            }
          : undefined)}
      >
        {isHiddenComponent ? null : (
          <>
            <Button
              size="small"
              onPress={handleOnSwap}
              disabled={isSwapUnsupported}
              testID="staking-is-hidden-component-btn"
            >
              {intl.formatMessage({ id: ETranslations.global_trade })}
            </Button>
            <ActionBuy
              hiddenIfDisabled
              showButtonStyle
              size="small"
              label={intl.formatMessage({ id: ETranslations.global_buy })}
              networkId={networkId}
              accountId={accountId}
              walletType={actionGuard ? actionGuard.walletType : wallet?.type}
              walletId={actionGuard ? actionGuard.walletId : (wallet?.id ?? '')}
              tokenAddress={token.address}
              tokenSymbol={token.symbol}
              source="earn"
              buyOnly={Boolean(actionGuard)}
              actionGuard={actionGuard}
            />
          </>
        )}
        {receiveAction}
      </XStack>
    </XStack>
  );
}

export function TradeOrBuy({
  token,
  accountId,
  networkId,
  containerStyle,
  actionGuard,
  receiveAction,
}: {
  token: IToken;
  accountId: string;
  networkId: string;
  containerStyle?: IXStackProps;
  actionGuard?: IFundingActionGuard;
  receiveAction?: ReactElement;
}) {
  return (
    <HomeTokenListProviderMirror>
      <BasicTradeOrBuy
        token={token}
        accountId={accountId}
        networkId={networkId}
        containerStyle={containerStyle}
        actionGuard={actionGuard}
        receiveAction={receiveAction}
      />
    </HomeTokenListProviderMirror>
  );
}
