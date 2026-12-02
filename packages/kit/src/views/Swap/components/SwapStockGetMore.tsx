import { useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack, usePopoverContext } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations, ETranslationsMock } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount } from '../utils/swapColdStartTokenCacheUtils';

export function SwapStockGetMore({ token }: { token: ISwapToken }) {
  const intl = useIntl();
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
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage(
          { id: ETranslations.earn_not_enough_token },
          { token: token.symbol },
        )}
      </SizableText>
      <SizableText size="$bodyMdMedium">
        {ETranslationsMock.stock_get_more__action}
      </SizableText>
    </XStack>
  );
}
