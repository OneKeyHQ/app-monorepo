import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  ActionList,
  Button,
  Icon,
  SizableText,
  Stack,
  Toast,
  useTabIsRefreshingFocused,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import {
  getFiatCryptoWidget,
  tryOpenHeadlessBuy,
} from '@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless';
import { ActionItem } from '@onekeyhq/kit/src/views/Home/components/WalletActions/RawActions';
import { WALLET_TYPE_WATCHING } from '@onekeyhq/shared/src/consts/dbConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  openFiatCryptoUrl,
  openUrlExternal,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IFiatCryptoType } from '@onekeyhq/shared/types/fiatCrypto';
import { EHeadlessBuyEntry } from '@onekeyhq/shared/types/fiatCrypto';

import type { IActionProps } from './type';

type IActionBuyProps = IActionProps & {
  buyBlockedByKeylessSunset?: boolean;
  inList?: boolean;
  onClose?: () => void;
  buyOnly?: boolean;
  actionGuard?: {
    isCurrent: () => boolean;
    verifyCurrent: () => Promise<boolean>;
  };
};

type IActionBuyContentProps = Omit<IActionBuyProps, 'isTabView'> & {
  focusParam: boolean;
};

// Shared with the aggregate Overview tab, which resolves the concrete network
// via the aggregate network selector before opening the fiat widget. Resolves
// whether it opened anything: Earn's ways row keeps its state when not.
export async function openFiatCryptoWidget({
  type,
  networkId,
  tokenAddress,
  tokenSymbol,
  accountId,
  walletId,
  walletType,
  source,
  isSoftwareWalletOnlyUser,
  actionGuard,
}: {
  type: IFiatCryptoType;
  networkId: string;
  tokenAddress: string;
  tokenSymbol: string;
  accountId: string;
  walletId: string;
  walletType?: string;
  source: IActionProps['source'];
  isSoftwareWalletOnlyUser: boolean;
  actionGuard?: IActionBuyProps['actionGuard'];
}): Promise<boolean> {
  const isCurrent = async () => {
    if (!actionGuard) return true;
    if (!actionGuard.isCurrent()) return false;
    const valid = await actionGuard.verifyCurrent();
    return valid && actionGuard.isCurrent();
  };
  if (type === 'buy' && (await blockIfKeylessSunset({ walletId, accountId }))) {
    return false;
  }
  if (actionGuard && !(await isCurrent())) return false;
  if (
    await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
      walletId,
    })
  ) {
    return false;
  }
  if (actionGuard && !(await isCurrent())) return false;

  if (type === 'buy') {
    defaultLogger.wallet.walletActions.buyStarted({
      tokenAddress,
      tokenSymbol,
      networkID: networkId,
    });
    defaultLogger.wallet.walletActions.actionBuy({
      walletType: walletType ?? '',
      networkId: networkId ?? '',
      source,
      isSoftwareWalletOnlyUser,
    });
  } else if (type === 'sell') {
    defaultLogger.wallet.walletActions.actionSell({
      walletType: walletType ?? '',
      networkId: networkId ?? '',
      source,
      isSoftwareWalletOnlyUser,
    });
  }

  // Native Headless buy intercept — after the analytics above so the buy
  // funnel stays intact; falls through to the web widget when unavailable.
  if (
    type === 'buy' &&
    (await tryOpenHeadlessBuy({
      networkId,
      tokenAddress,
      accountId,
      entryFrom: EHeadlessBuyEntry.TokenDetail,
      walletId,
    }))
  ) {
    return true;
  }
  if (actionGuard && !(await isCurrent())) return false;

  const widget = await getFiatCryptoWidget({
    walletId,
    networkId,
    tokenAddress,
    accountId,
    type,
  });
  if (actionGuard && !(await isCurrent())) return false;
  if (!widget) return false;
  const { url } = widget;
  if (!url) {
    Toast.error({ title: 'Failed to get widget url' });
    return false;
  }
  if (platformEnv.isDesktop || platformEnv.isNative) {
    openFiatCryptoUrl(url);
  } else {
    openUrlExternal(url);
  }
  return true;
}

function ActionBuyContent({
  networkId,
  tokenAddress,
  tokenSymbol,
  accountId,
  walletId,
  walletType,
  disabled,
  buyBlockedByKeylessSunset,
  source,
  focusParam,
  inList = false,
  onClose = () => {},
  buyOnly = false,
  actionGuard,
  ...rest
}: IActionBuyContentProps) {
  const intl = useIntl();
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);

  const { result: supportState } = usePromiseResult(
    async () => {
      if (buyOnly) {
        const buy = await backgroundApiProxy.serviceFiatCrypto.isTokenSupported(
          {
            networkId,
            tokenAddress,
            type: 'buy',
          },
        );
        return { buy, sell: false, resolved: true };
      }
      const [buy, sell] = await Promise.all([
        backgroundApiProxy.serviceFiatCrypto.isTokenSupported({
          networkId,
          tokenAddress,
          type: 'buy',
        }),
        backgroundApiProxy.serviceFiatCrypto.isTokenSupported({
          networkId,
          tokenAddress,
          type: 'sell',
        }),
      ]);
      return { buy, sell, resolved: true };
    },
    [networkId, tokenAddress, buyOnly],
    {
      initResult: { buy: false, sell: false, resolved: false },
      debounced: 100,
      overrideIsFocused: (isPageFocused) => isPageFocused && focusParam,
    },
  );

  const isBuySupported = supportState.buy;
  const isSellSupported = supportState.sell;
  const isResolved = supportState.resolved;
  const bothSupported = isBuySupported && isSellSupported;
  const neitherSupported = isResolved && !isBuySupported && !isSellSupported;

  const isDisabled = useMemo(() => {
    if (!isResolved) {
      return true;
    }
    if (walletType === WALLET_TYPE_WATCHING && !platformEnv.isDev) {
      return true;
    }
    if (neitherSupported || (buyOnly && !isBuySupported)) {
      return true;
    }
    return false;
  }, [isResolved, walletType, neitherSupported, buyOnly, isBuySupported]);

  const effectiveDisabled = disabled || isDisabled;
  const { isSunset } = useKeylessSunset();
  const isBuyBlocked =
    isBuySupported &&
    (buyBlockedByKeylessSunset ??
      (isSunset && !!getKeylessDestinationWalletId({ walletId, accountId })));

  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();

  const openFiatUrl = useCallback(
    async (type: IFiatCryptoType) => {
      if (type === 'buy' && isBuyBlocked) {
        showBotWalletDisabledToast('addMoney', 'keylessSunset');
        return;
      }
      if (loadingRef.current) return;

      loadingRef.current = true;
      setLoading(true);

      try {
        await openFiatCryptoWidget({
          type,
          networkId,
          tokenAddress,
          tokenSymbol,
          accountId,
          walletId,
          walletType,
          source,
          isSoftwareWalletOnlyUser,
          actionGuard,
        });
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [
      isBuyBlocked,
      walletId,
      tokenAddress,
      tokenSymbol,
      networkId,
      walletType,
      source,
      isSoftwareWalletOnlyUser,
      accountId,
      actionGuard,
    ],
  );

  const handleDirectPress = useCallback(async () => {
    if (effectiveDisabled) return;
    if (isBuySupported) {
      await openFiatUrl('buy');
    } else if (!buyOnly && isSellSupported) {
      await openFiatUrl('sell');
    }
  }, [
    buyOnly,
    effectiveDisabled,
    isBuySupported,
    isSellSupported,
    openFiatUrl,
  ]);

  // Always show "出入金" — the label only changes to single-mode after the
  // support check confirms exactly one direction is available.
  /* eslint-disable no-nested-ternary */
  const label = buyOnly
    ? intl.formatMessage({ id: ETranslations.global_buy })
    : bothSupported || (!isBuySupported && !isSellSupported)
      ? intl.formatMessage({ id: ETranslations.buy_and_sell })
      : isBuySupported
        ? intl.formatMessage({ id: ETranslations.global_buy })
        : intl.formatMessage({ id: ETranslations.global_cash_out });
  /* eslint-enable no-nested-ternary */

  const iconName = 'CurrencyDollarOutline' as const;
  const actionItemIcon =
    source === 'earn' && rest.showButtonStyle ? null : iconName;

  if (inList) {
    if (bothSupported && !buyOnly) {
      return (
        <>
          <ActionList.Item
            testID="token-details-more-buy"
            icon="PlusLargeOutline"
            label={intl.formatMessage({ id: ETranslations.global_buy })}
            disabled={effectiveDisabled || loading || isBuyBlocked}
            allowPressWhenDisabled={
              isBuyBlocked && !effectiveDisabled && !loading
            }
            onClose={onClose}
            onPress={() => openFiatUrl('buy')}
          />
          <ActionList.Item
            testID="token-details-more-sell"
            icon="MinusLargeOutline"
            label={intl.formatMessage({ id: ETranslations.global_cash_out })}
            disabled={effectiveDisabled || loading}
            onClose={onClose}
            onPress={() => openFiatUrl('sell')}
          />
        </>
      );
    }
    return (
      <ActionList.Item
        testID="token-details-more-buy"
        icon={iconName}
        label={label}
        disabled={effectiveDisabled || loading || isBuyBlocked}
        allowPressWhenDisabled={isBuyBlocked && !effectiveDisabled && !loading}
        onClose={onClose}
        onPress={handleDirectPress}
      />
    );
  }

  // Single-action or loading: buy-only or sell-only → direct URL, use ActionItem
  if (!bothSupported || rest.showButtonStyle || buyOnly) {
    return (
      <ActionItem
        loading={loading}
        label={label}
        icon={actionItemIcon}
        disabled={effectiveDisabled || isBuyBlocked}
        allowPressWhenDisabled={isBuyBlocked && !effectiveDisabled}
        onPress={handleDirectPress}
        {...rest}
      />
    );
  }

  // Both supported: dropdown with Buy / Cash Out options
  // Follow ActionMore pattern: mobile → ActionList.show(), desktop → declarative <ActionList>
  const sections = [
    {
      items: [
        {
          label: intl.formatMessage({ id: ETranslations.global_buy }),
          icon: 'PlusLargeOutline' as const,
          disabled: isBuyBlocked,
          allowPressWhenDisabled: isBuyBlocked,
          onPress: () => openFiatUrl('buy'),
        },
        {
          label: intl.formatMessage({ id: ETranslations.global_cash_out }),
          icon: 'MinusLargeOutline' as const,
          onPress: () => openFiatUrl('sell'),
        },
      ],
    },
  ];

  const handleMobilePress = () => {
    if (effectiveDisabled) return;
    ActionList.show({
      title: label,
      sections,
    });
  };

  // showButtonStyle: compact button with ActionList popover
  if (rest.showButtonStyle) {
    return (
      <ActionList
        title={label}
        disabled={effectiveDisabled}
        sections={sections}
        renderTrigger={
          <Button
            testID="asset-details-handle-mobile-press-btn"
            icon={iconName}
            loading={loading}
            disabled={effectiveDisabled}
            {...rest}
          >
            {label}
          </Button>
        }
      />
    );
  }

  return (
    <>
      {/* Mobile: Card style */}
      <Stack
        flex={1}
        flexBasis={0}
        alignItems="center"
        justifyContent="center"
        bg="$bgStrong"
        borderRadius="$4"
        pt="$2.5"
        pb="$1"
        px="$1"
        userSelect="none"
        hoverStyle={{ bg: '$bgStrongHover' }}
        pressStyle={{ bg: '$bgStrongActive' }}
        focusable
        focusVisibleStyle={{
          outlineColor: '$focusRing',
          outlineStyle: 'solid',
          outlineWidth: 2,
        }}
        $gtSm={{ display: 'none' }}
        {...(effectiveDisabled && { opacity: 0.4 })}
        onPress={handleMobilePress}
      >
        <Stack>
          <Icon
            name={iconName}
            size="$6"
            color={effectiveDisabled ? '$iconDisabled' : '$icon'}
          />
        </Stack>
        <SizableText
          my="$1"
          textAlign="center"
          size="$bodySm"
          color={effectiveDisabled ? '$textDisabled' : '$text'}
        >
          {label}
        </SizableText>
      </Stack>

      {/* Desktop: Button with ActionList popover */}
      <Stack display="none" $gtSm={{ display: 'flex' }}>
        <ActionList
          title={label}
          disabled={effectiveDisabled}
          sections={sections}
          renderTrigger={
            <Button
              testID="asset-details-btn"
              variant="secondary"
              size="large"
              icon={iconName}
              loading={loading}
              disabled={effectiveDisabled}
            >
              {label}
            </Button>
          }
        />
      </Stack>
    </>
  );
}

function ActionBuyWithTabFocus(props: Omit<IActionBuyProps, 'isTabView'>) {
  const { isFocused } = useTabIsRefreshingFocused();

  return <ActionBuyContent {...props} focusParam={isFocused} />;
}

function ActionBuy(props: IActionBuyProps) {
  const { isTabView, ...contentProps } = props;

  if (isTabView) {
    return <ActionBuyWithTabFocus {...contentProps} />;
  }

  return <ActionBuyContent {...contentProps} focusParam />;
}

export default ActionBuy;
