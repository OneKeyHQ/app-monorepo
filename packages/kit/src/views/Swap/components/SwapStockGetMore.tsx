import { useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack, usePopoverContext } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount } from '../utils/swapColdStartTokenCacheUtils';

export function SwapStockGetMore({ token }: { token: ISwapToken }) {
  const intl = useIntl();
  const networkName = networkUtils.getLocalNetworkInfo(token.networkId)?.name;
  const navigation = useAppNavigation();
  const { closePopover } = usePopoverContext();
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const accountKey =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
      selectedAccount,
    );
  const indexedAccountId = selectedAccount?.indexedAccountId;
  const otherWalletTypeAccountId = selectedAccount?.othersWalletAccountId;
  const stockFunding = useMemo(
    () => ({
      accountKey: accountKey ?? '',
      indexedAccountId,
      otherWalletTypeAccountId,
    }),
    [accountKey, indexedAccountId, otherWalletTypeAccountId],
  );

  useEffect(() => {
    void backgroundApiProxy.serviceSwap
      .getStockFundingFromToken({ stockFunding, toToken: token })
      .catch(() => undefined);
  }, [stockFunding, token]);

  return (
    <XStack
      testID="stock-pay-get-more"
      bg="$bgSubdued"
      px="$4"
      py="$3"
      gap="$1"
      justifyContent="center"
      flexWrap="wrap"
      cursor="pointer"
      onPress={async () => {
        if (platformEnv.isNative) {
          // Native modal presentation must wait for the token sheet to exit.
          await closePopover?.();
        } else {
          void closePopover?.();
        }
        navigation.pushModal(EModalRoutes.SwapModal, {
          screen: EModalSwapRoutes.SwapStockFunding,
          params: {
            stockFunding,
            importAccountKey: accountKey,
            importToToken: token,
            swapTabSwitchType: ESwapTabSwitchType.SWAP,
            swapSource: ESwapSource.MARKET,
            clearInputAmounts: true,
          },
        });
      }}
    >
      {networkName ? (
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage(
            { id: ETranslations.market_need_token_on_network__desc },
            { symbol: token.symbol, network: networkName },
          )}
        </SizableText>
      ) : null}
      <SizableText size="$bodyMdMedium">
        {intl.formatMessage({ id: ETranslations.market_swap_it__action })}
      </SizableText>
    </XStack>
  );
}
