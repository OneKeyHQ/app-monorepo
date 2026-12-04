import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useSharedValue } from 'react-native-reanimated';

import {
  Badge,
  Button,
  Dialog,
  Divider,
  Icon,
  Notice,
  Page,
  ScrollView,
  Select,
  SizableText,
  Spinner,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { TabBar, TabBarItem } from '@onekeyhq/components/src/composite/TabBar';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { NativeTokenSelectorList } from '@onekeyhq/kit/src/components/TokenListView/NativeTokenSelectorList';
import { ProviderJotaiContextTokenList } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList';
import { LocalWalletPasswordAlertContent } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/LocalWalletPasswordAlert';
import {
  getBirthdayInputError,
  readEnableBirthday,
} from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/LocalWalletRepairControls';
import {
  PrivacyEnableContent,
  createPrivacyEnableForm,
} from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/PrivacyEnableContent';
import TokenDetailsBalanceHero from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/TokenDetailsBalanceHero';
import { TokenPrivacyPanel } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/TokenPrivacyPanel';
import type { ITokenPrivacyPanelState } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/TokenPrivacyPanel';
import { RawActions } from '@onekeyhq/kit/src/views/Home/components/WalletActions/RawActions';
import {
  ReceiveCard,
  ReceiveCardCell,
} from '@onekeyhq/kit/src/views/Receive/components/ReceiveCard';
import { ReceivePrivacyPromotion } from '@onekeyhq/kit/src/views/Receive/components/ReceivePrivacyPromotion';
import { ReceivePrivacyStatus } from '@onekeyhq/kit/src/views/Receive/components/ReceivePrivacyStatus';
import { ReceivePrivacySyncGate } from '@onekeyhq/kit/src/views/Receive/components/ReceivePrivacySyncGate';
import { ReceiveQRCode } from '@onekeyhq/kit/src/views/Receive/components/ReceiveQRCode';
import { ReceiveTitle } from '@onekeyhq/kit/src/views/Receive/components/ReceiveTitle';
import xmrSettings from '@onekeyhq/kit-bg/src/vaults/impls/xmr/settings';
import zcashSettings from '@onekeyhq/kit-bg/src/vaults/impls/zcash/settings';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import { PrivacyAccountManagementPreview } from './PrivacyAccountManagement';

type IPreviewChain = 'zec' | 'xmr';

const PREVIEW_NETWORKS = {
  zec: {
    symbol: 'ZEC',
    name: 'Zcash',
    logoURI: 'https://uni.onekey-asset.com/static/chain/zcash.png',
  },
  xmr: {
    symbol: 'XMR',
    name: 'Monero',
    logoURI: 'https://common.onekey-asset.com/chain/monero.png',
  },
};

const PREVIEW_STATES: {
  value: ITokenPrivacyPanelState;
  label: string;
}[] = [
  { value: 'disabled', label: 'Not enabled' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'syncing', label: 'Syncing' },
  { value: 'synced', label: 'Synced' },
  { value: 'stopped', label: 'Paused' },
  { value: 'error', label: 'Error' },
];

const PREVIEW_TABS = ['Public', 'Private'];

const SYNC_PREVIEW_TOKEN: IAccountToken = {
  ...PREVIEW_NETWORKS.xmr,
  $key: 'xmr--0_native',
  networkId: 'xmr--0',
  decimals: 12,
  address: '',
  isNative: true,
};
const SYNC_PREVIEW_ROWS = [SYNC_PREVIEW_TOKEN];
const SYNC_PREVIEW_BALANCES: Record<string, ITokenFiat> = {
  [SYNC_PREVIEW_TOKEN.$key]: {
    balance: '8631000000',
    balanceParsed: '0.008631',
    fiatValue: '0.35',
    price: 40.55,
    currency: 'usd',
  },
};
const SYNC_PREVIEW_OPTIONS = [
  { value: 'syncing', label: ETranslations.global_syncing },
  { value: 'paused', label: ETranslations.syncing_paused__title },
  { value: 'synced', label: ETranslations.global_synced },
] as const;

function PrivacyHomeTokenPreview() {
  const intl = useIntl();
  const [state, setState] = useState<'syncing' | 'paused' | 'synced'>(
    'syncing',
  );
  const statusLabel = intl.formatMessage({
    id:
      state === 'paused'
        ? ETranslations.syncing_paused__title
        : ETranslations.global_syncing,
  });
  return (
    <YStack gap="$5">
      <XStack gap="$2" flexWrap="wrap">
        {SYNC_PREVIEW_OPTIONS.map((option) => (
          <Button
            key={option.value}
            testID={`privacy-home-sync-${option.value}`}
            size="small"
            variant={state === option.value ? 'primary' : 'secondary'}
            onPress={() => setState(option.value)}
          >
            {intl.formatMessage({ id: option.label })}
          </Button>
        ))}
      </XStack>
      <YStack height={140}>
        <ProviderJotaiContextTokenList>
          <NativeTokenSelectorList
            testID="privacy-home-sync-list"
            rows={SYNC_PREVIEW_ROWS}
            networkId="xmr--0"
            tokenListMap={SYNC_PREVIEW_BALANCES}
            currentNetworkName="Monero"
            crossNetworkGroupingActive={false}
            zeroFillMissingFiat={false}
            showProcessingState={false}
            isSearching={false}
            empty={<YStack />}
            nativeTokenStatus={
              state === 'synced'
                ? undefined
                : {
                    networkId: 'xmr--0',
                    label: statusLabel,
                    loading: state === 'syncing',
                  }
            }
          />
        </ProviderJotaiContextTokenList>
      </YStack>
    </YStack>
  );
}

function PrivacyTokenDetailsPreview() {
  const intl = useIntl();
  const [chain, setChain] = useState<IPreviewChain>('zec');
  const [view, setView] = useState<'transparent' | 'private'>('transparent');
  const focusedTab = useSharedValue(PREVIEW_TABS[0]);
  const handleTabPress = useCallback(
    (name: string) => {
      if (!PREVIEW_TABS.includes(name)) return;
      focusedTab.value = name;
      setView(name === 'Private' ? 'private' : 'transparent');
    },
    [focusedTab],
  );
  const [state, setState] = useState<ITokenPrivacyPanelState>('disabled');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(true);
  const [showReceive, setShowReceive] = useState(true);
  const [walletScenario, setWalletScenario] = useState<'new' | 'existing'>(
    'existing',
  );
  const [receiveForms, setReceiveForms] = useState<
    Record<IPreviewChain, 'public' | 'private'>
  >({ zec: 'public', xmr: 'private' });
  const [simulateSetup, setSimulateSetup] = useState(false);
  const [mobileDataPaused, setMobileDataPaused] = useState(false);
  const [accountLimitReached, setAccountLimitReached] = useState(false);
  const receiveAddressForm = chain === 'xmr' ? 'private' : receiveForms[chain];
  const birthdayHintTimestamp =
    walletScenario === 'new' ? new Date(2026, 9, 12).getTime() : undefined;
  const [lastSyncedAt, setLastSyncedAt] = useState(() =>
    new Date(2026, 9, 27, 14, 17, 28).getTime(),
  );
  const openEnablePreview = useCallback(
    (fromReceive = false) => {
      if (accountLimitReached) {
        Dialog.show({
          title: intl.formatMessage({
            id: ETranslations.privacy_slots_full__title,
          }),
          description: intl.formatMessage(
            { id: ETranslations.privacy_slots_full__desc },
            { max: 5, accountName: 'Preview account' },
          ),
          showConfirmButton: false,
          showCancelButton: true,
          onCancelText: intl.formatMessage({ id: ETranslations.global_close }),
        });
        return;
      }
      const networkId = chain === 'zec' ? 'zec--0' : 'xmr--0';
      const earliestBirthday = (chain === 'zec' ? zcashSettings : xmrSettings)
        .localWallet?.accountSetup.earliestBirthday;
      const formRef = createPrivacyEnableForm({ earliestBirthday });
      Dialog.show({
        title: intl.formatMessage({
          id: ETranslations.privacy_enable_account__title,
        }),
        renderContent: (
          <PrivacyEnableContent
            networkId={networkId}
            accountId="privacy-preview-account"
            formRef={formRef}
            birthdayHintTimestamp={birthdayHintTimestamp}
            earliestBirthday={earliestBirthday}
          />
        ),
        showConfirmButton: true,
        showCancelButton: true,
        onConfirmText: intl.formatMessage({ id: ETranslations.global_enable }),
        onConfirm: ({ preventClose }) => {
          if (
            !readEnableBirthday(formRef.current, earliestBirthday, networkId)
          ) {
            Toast.error({
              title: intl.formatMessage({
                id: getBirthdayInputError(formRef.current.mode),
              }),
            });
            preventClose();
            return;
          }
          if (fromReceive) {
            setReceiveForms((forms) => ({ ...forms, [chain]: 'private' }));
          } else {
            handleTabPress('Private');
          }
          setState('preparing');
          setSimulateSetup(true);
        },
      });
    },
    [accountLimitReached, birthdayHintTimestamp, chain, handleTabPress, intl],
  );

  const resumePreview = useCallback(() => {
    setReceiveForms((forms) => ({ ...forms, [chain]: 'private' }));
    setState('preparing');
    setSimulateSetup(true);
  }, [chain]);

  useEffect(() => {
    if (!simulateSetup || state !== 'preparing') return;
    const timer = setTimeout(() => {
      setState('syncing');
      setSimulateSetup(false);
    }, 1200);
    return () => clearTimeout(timer);
  }, [chain, simulateSetup, state]);

  useEffect(() => {
    setIsRefreshing(false);
  }, [chain, state, view]);

  useEffect(() => {
    if (!isRefreshing) return;
    const timer = setTimeout(() => {
      setLastSyncedAt(Date.now());
      setIsRefreshing(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [isRefreshing, chain, state, view]);

  const network = PREVIEW_NETWORKS[chain];
  const isPrivate = chain === 'xmr' || view === 'private';
  const isPrivateSynced = isPrivate && state === 'synced';
  const isPrivateSetup = isPrivate && state === 'disabled';
  const hasSampleBalance =
    !isPrivateSetup && (!isPrivate || state !== 'preparing');
  const sampleBalance = chain === 'zec' ? '1.2345' : '0.1234';
  const isPrivateReceive = receiveAddressForm === 'private';
  const receiveReady =
    !isPrivateReceive || state === 'syncing' || state === 'synced';
  const addressFormLabel = intl.formatMessage({
    id: isPrivateReceive
      ? ETranslations.private_send_private_option
      : ETranslations.privacy_balance_public__title,
  });

  let receiveContent: ReactNode;
  if (receiveReady) {
    receiveContent = (
      <>
        <ReceiveCardCell alignItems="center" py="$6" gap="$3">
          <ReceiveQRCode
            value={`OneKey UI preview — ${network.name} ${receiveAddressForm}. Not a payment address.`}
            size={220}
          />
          <SizableText size="$bodySm" color="$textSubdued">
            Demo QR · Do not send funds
          </SizableText>
        </ReceiveCardCell>
        <ReceiveCardCell p="$4" gap="$1">
          <SizableText size="$bodySm" color="$textSubdued">
            Sample address · UI preview only
          </SizableText>
        </ReceiveCardCell>
      </>
    );
  } else if (state === 'preparing') {
    receiveContent = (
      <ReceiveCardCell
        minHeight={320}
        alignItems="center"
        justifyContent="center"
        gap="$3"
      >
        <Spinner size="large" />
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage({ id: ETranslations.global_preparing })}
        </SizableText>
      </ReceiveCardCell>
    );
  } else if (state === 'error') {
    receiveContent = (
      <ReceiveCardCell
        minHeight={320}
        p="$5"
        alignItems="center"
        justifyContent="center"
        gap="$4"
      >
        <Icon name="ErrorOutline" size="$8" color="$iconSubdued" />
        <SizableText size="$bodyMd" textAlign="center">
          {intl.formatMessage({
            id: ETranslations.privacy_error_setup_incomplete__msg,
          })}
        </SizableText>
        <Button variant="primary" onPress={resumePreview}>
          {intl.formatMessage({ id: ETranslations.global_retry })}
        </Button>
      </ReceiveCardCell>
    );
  } else {
    receiveContent = (
      <ReceivePrivacySyncGate
        paused={state === 'stopped'}
        onEnable={() => {
          if (state === 'stopped') resumePreview();
          else openEnablePreview(true);
        }}
      />
    );
  }
  let receiveStatus: 'syncing' | 'synced' | 'waitingWifi' = 'syncing';
  if (state === 'synced') {
    receiveStatus = 'synced';
  } else if (mobileDataPaused) {
    receiveStatus = 'waitingWifi';
  }

  return (
    <YStack gap="$5">
      <YStack
        testID="privacy-token-preview-notice"
        bg="$bgCautionSubdued"
        p="$3"
        borderRadius="$3"
        gap="$1"
      >
        <SizableText size="$bodyMdMedium" color="$textCaution">
          Sample data · UI preview
        </SizableText>
        <SizableText size="$bodySm" color="$textSubdued">
          Controls change this preview only. No wallet is enabled or scanned.
        </SizableText>
      </YStack>

      <XStack gap="$2" flexWrap="wrap">
        {(['zec', 'xmr'] as const).map((item) => (
          <Button
            key={item}
            testID={`privacy-preview-chain-${item}`}
            size="small"
            variant={chain === item ? 'primary' : 'secondary'}
            onPress={() => {
              setChain(item);
              setSimulateSetup(false);
              setMobileDataPaused(false);
              setState('disabled');
            }}
          >
            {PREVIEW_NETWORKS[item].name}
          </Button>
        ))}
        <Button
          testID="privacy-preview-sync-start"
          size="small"
          variant="secondary"
          onPress={() => openEnablePreview(showReceive)}
        >
          {intl.formatMessage({
            id: ETranslations.privacy_sync_start__title,
          })}
        </Button>
        <Button
          testID="privacy-preview-receive"
          size="small"
          onPress={() => setShowReceive(!showReceive)}
        >
          {showReceive ? 'Token details' : 'Receive preview'}
        </Button>
      </XStack>

      <YStack gap="$3">
        <XStack gap="$2" flexWrap="wrap" alignItems="center">
          <SizableText size="$bodySmMedium" color="$textSubdued" minWidth={100}>
            Wallet origin
          </SizableText>
          {(['existing', 'new'] as const).map((scenario) => (
            <Button
              key={scenario}
              testID={`privacy-preview-wallet-${scenario}`}
              size="small"
              variant={walletScenario === scenario ? 'primary' : 'tertiary'}
              onPress={() => setWalletScenario(scenario)}
            >
              {scenario === 'new' ? 'Created in OneKey' : 'Imported / unknown'}
            </Button>
          ))}
        </XStack>
        <XStack gap="$2" flexWrap="wrap" alignItems="center">
          <SizableText size="$bodySmMedium" color="$textSubdued" minWidth={100}>
            Preview state
          </SizableText>
          {PREVIEW_STATES.map((item) => (
            <Button
              key={item.value}
              testID={`privacy-preview-state-${item.value}`}
              size="small"
              variant={state === item.value ? 'primary' : 'tertiary'}
              onPress={() => {
                setState(item.value);
                setSimulateSetup(false);
                setMobileDataPaused(false);
                if (item.value === 'disabled') {
                  setReceiveForms({ zec: 'public', xmr: 'private' });
                } else {
                  setReceiveForms((forms) => ({
                    ...forms,
                    [chain]: 'private',
                  }));
                }
              }}
            >
              {item.label}
            </Button>
          ))}
          <Button
            testID="privacy-preview-waiting-wifi"
            size="small"
            variant={mobileDataPaused ? 'primary' : 'tertiary'}
            onPress={() => {
              setState('syncing');
              setSimulateSetup(false);
              setMobileDataPaused(true);
              setReceiveForms((forms) => ({ ...forms, [chain]: 'private' }));
            }}
          >
            Waiting for Wi-Fi
          </Button>
          <Button
            testID="privacy-preview-slots-full"
            size="small"
            variant={accountLimitReached ? 'primary' : 'tertiary'}
            onPress={() => setAccountLimitReached(!accountLimitReached)}
          >
            {accountLimitReached ? '5 / 5 accounts' : 'Account limit'}
          </Button>
          {chain === 'xmr' ? (
            <Button
              testID="privacy-preview-needs-verification"
              size="small"
              variant={needsVerification ? 'primary' : 'tertiary'}
              onPress={() => setNeedsVerification(!needsVerification)}
            >
              Unverified funds
            </Button>
          ) : null}
        </XStack>
      </YStack>

      {showReceive ? (
        <YStack maxWidth={384} width="100%" alignSelf="center" gap="$5" py="$5">
          <ReceiveTitle
            title={`Receive ${network.symbol}`}
            logo={{
              uri: network.logoURI,
              symbol: network.symbol,
              before: 'Receive',
              after: '',
              hasGap: true,
            }}
          />
          <ReceiveCard
            testID="privacy-preview-receive-card"
            headerLeft={
              <XStack alignItems="center" gap="$2" flexShrink={0}>
                <Token size="xs" tokenImageUri={network.logoURI} />
                <SizableText size="$bodySmMedium">{network.name}</SizableText>
              </XStack>
            }
            headerRight={
              chain === 'zec' ? (
                <Select<'public' | 'private'>
                  title={intl.formatMessage({ id: ETranslations.address_type })}
                  value={receiveAddressForm}
                  disabled={state === 'preparing'}
                  items={[
                    {
                      label: intl.formatMessage({
                        id: ETranslations.privacy_balance_public__title,
                      }),
                      value: 'public',
                    },
                    {
                      label: intl.formatMessage({
                        id: ETranslations.private_send_private_option,
                      }),
                      value: 'private',
                    },
                  ]}
                  onChange={(next) => {
                    if (next === 'private' && state === 'disabled') {
                      openEnablePreview(true);
                    } else if (next === 'private' && state === 'stopped') {
                      resumePreview();
                    } else {
                      setReceiveForms((forms) => ({ ...forms, [chain]: next }));
                    }
                  }}
                  placement="bottom-end"
                  renderTrigger={({ onPress }) => (
                    <Button
                      testID="privacy-preview-address-type"
                      variant="tertiary"
                      size="small"
                      disabled={state === 'preparing'}
                      onPress={onPress}
                      iconAfter="ChevronDownSmallOutline"
                    >
                      {addressFormLabel}
                    </Button>
                  )}
                />
              ) : null
            }
          >
            {receiveContent}
          </ReceiveCard>
          {chain === 'zec' &&
          !isPrivateReceive &&
          (state === 'disabled' || state === 'stopped') ? (
            <ReceivePrivacyPromotion
              paused={state === 'stopped'}
              onEnable={() => {
                if (state === 'stopped') resumePreview();
                else openEnablePreview(true);
              }}
            />
          ) : null}
          {isPrivateReceive && receiveReady ? (
            <ReceivePrivacyStatus
              state={receiveStatus}
              onEnableMobileData={() => setMobileDataPaused(false)}
            />
          ) : null}
        </YStack>
      ) : (
        <YStack
          testID="privacy-token-details-preview"
          borderWidth="$px"
          borderColor="$borderSubdued"
          borderRadius="$5"
          overflow="hidden"
          bg="$bgApp"
        >
          <XStack px="$5" py="$4" gap="$3" alignItems="center">
            <Token size="md" tokenImageUri={network.logoURI} />
            <SizableText size="$headingLg">{network.symbol}</SizableText>
            <Badge>{network.name}</Badge>
          </XStack>

          {chain === 'zec' ? (
            <TabBar
              scrollable
              tabNames={PREVIEW_TABS}
              focusedTab={focusedTab}
              onTabPress={handleTabPress}
              renderItem={(itemProps, index) => (
                <TabBarItem
                  {...itemProps}
                  testID={`privacy-preview-tab-${index === 0 ? 'transparent' : 'private'}`}
                />
              )}
            />
          ) : null}

          <YStack px="$5" pt="$5" pb="$6" gap="$5">
            {isPrivate && !isPrivateSynced ? (
              <TokenPrivacyPanel
                state={state}
                progress={
                  state === 'syncing' || state === 'stopped' ? 64 : undefined
                }
                detail={
                  state === 'error'
                    ? 'Unable to connect. Try again.'
                    : undefined
                }
                updatedAtLabel={
                  state === 'stopped'
                    ? intl.formatMessage(
                        { id: ETranslations.backup_updated_time },
                        { time: '14:17' },
                      )
                    : undefined
                }
                onEnable={() => openEnablePreview()}
                onStop={() => setState('stopped')}
                onSync={() => setState('syncing')}
              />
            ) : null}

            {!isPrivateSetup ? (
              <YStack>
                <TokenDetailsBalanceHero
                  isLoading={false}
                  currency="USD"
                  fiatValue={hasSampleBalance ? '42.00' : undefined}
                  balanceParsed={hasSampleBalance ? sampleBalance : undefined}
                  sync={
                    isPrivateSynced
                      ? {
                          isRefreshing,
                          lastSyncedAt,
                          onRefresh: () => setIsRefreshing(true),
                        }
                      : undefined
                  }
                />
                {chain === 'xmr' && needsVerification ? (
                  <LocalWalletPasswordAlertContent
                    amount="0.025 XMR"
                    presentation="tokenDetails"
                    isVerifying={false}
                    onVerify={async () => setNeedsVerification(false)}
                  />
                ) : null}
                <RawActions flexWrap="wrap">
                  <RawActions.Send disabled />
                  <RawActions.Receive disabled />
                  <RawActions.Swap disabled />
                </RawActions>
              </YStack>
            ) : null}

            {!isPrivate ? (
              <YStack gap="$2">
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({ id: ETranslations.global_my_address })}
                </SizableText>
                <SizableText size="$bodyMd">Sample address</SizableText>
              </YStack>
            ) : null}
          </YStack>

          {!isPrivateSetup ? (
            <>
              <Divider />
              <YStack py="$10" px="$5" alignItems="center" gap="$3">
                <Icon
                  name="ClockTimeHistoryOutline"
                  size="$10"
                  color="$iconSubdued"
                />
                <SizableText size="$headingMd">
                  {intl.formatMessage({
                    id: ETranslations.global_no_transactions_yet,
                  })}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  textAlign="center"
                  color="$textSubdued"
                >
                  Sample activity only
                </SizableText>
              </YStack>
            </>
          ) : null}
        </YStack>
      )}
    </YStack>
  );
}

type ISwapVerifyStage = 'pending' | 'verifying' | 'verified';

const SWAP_VERIFY_STAGES: { value: ISwapVerifyStage; label: string }[] = [
  { value: 'pending', label: 'Needs verifying' },
  { value: 'verifying', label: 'Verifying' },
  { value: 'verified', label: 'Verified' },
];
const SWAP_VERIFY_AMOUNTS = ['0.33880113', '1234.567890123456'];

// Funds that wait for the password are hard to come by on a real wallet, so
// this shows what Swap puts above its button for them, with sample figures.
function PrivacySwapVerifyPreview() {
  const intl = useIntl();
  const [stage, setStage] = useState<ISwapVerifyStage>('pending');
  const [amount, setAmount] = useState(SWAP_VERIFY_AMOUNTS[0]);
  const [hasPendingSend, setHasPendingSend] = useState(false);

  useEffect(() => {
    if (stage !== 'verifying') return;
    const timer = setTimeout(() => setStage('verified'), 1500);
    return () => clearTimeout(timer);
  }, [stage]);

  return (
    <YStack gap="$5">
      <XStack gap="$2" flexWrap="wrap">
        {SWAP_VERIFY_STAGES.map((option) => (
          <Button
            key={option.value}
            testID={`privacy-swap-verify-${option.value}`}
            size="small"
            variant={stage === option.value ? 'primary' : 'secondary'}
            onPress={() => setStage(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </XStack>
      <XStack gap="$2" flexWrap="wrap">
        {SWAP_VERIFY_AMOUNTS.map((option) => (
          <Button
            key={option}
            testID={`privacy-swap-verify-amount-${option}`}
            size="small"
            variant={amount === option ? 'primary' : 'secondary'}
            onPress={() => setAmount(option)}
          >
            {option}
          </Button>
        ))}
        <Button
          testID="privacy-swap-verify-pending-send"
          size="small"
          variant={hasPendingSend ? 'primary' : 'secondary'}
          onPress={() => setHasPendingSend((value) => !value)}
        >
          Pending send
        </Button>
      </XStack>
      <YStack gap="$2" maxWidth={420}>
        {hasPendingSend ? (
          <Notice
            type="warning"
            title={intl.formatMessage({
              id: ETranslations.privacy_error_pending_send__msg,
            })}
          />
        ) : null}
        {stage === 'verified' ? null : (
          <LocalWalletPasswordAlertContent
            amount={`${amount} XMR`}
            presentation="notice"
            isVerifying={stage === 'verifying'}
            onVerify={async () => setStage('verifying')}
          />
        )}
        <Button
          testID="privacy-swap-verify-action"
          size="large"
          variant="primary"
          disabled
        >
          {intl.formatMessage({
            id: ETranslations.swap_page_button_enter_amount,
          })}
        </Button>
      </YStack>
    </YStack>
  );
}

export default function PrivacyTokenDetailsGallery() {
  const intl = useIntl();
  const [preview, setPreview] = useState<
    'token' | 'management' | 'home' | 'swap'
  >('token');
  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.preview__action })}
      />
      <Page.Body>
        <ScrollView contentContainerStyle={{ p: '$5' }}>
          <XStack gap="$2" pb="$5" flexWrap="wrap">
            <Button
              testID="privacy-preview-home-token"
              size="small"
              variant={preview === 'home' ? 'primary' : 'secondary'}
              onPress={() => setPreview('home')}
            >
              {intl.formatMessage({ id: ETranslations.global_home })}
            </Button>
            <Button
              testID="privacy-preview-token-details"
              size="small"
              variant={preview === 'token' ? 'primary' : 'secondary'}
              onPress={() => setPreview('token')}
            >
              {intl.formatMessage({
                id: ETranslations.trade_stocks_token_details,
              })}
            </Button>
            <Button
              testID="privacy-preview-account-management"
              size="small"
              variant={preview === 'management' ? 'primary' : 'secondary'}
              onPress={() => setPreview('management')}
            >
              {intl.formatMessage({ id: ETranslations.global_manage_accounts })}
            </Button>
            <Button
              testID="privacy-preview-swap"
              size="small"
              variant={preview === 'swap' ? 'primary' : 'secondary'}
              onPress={() => setPreview('swap')}
            >
              {intl.formatMessage({ id: ETranslations.global_swap })}
            </Button>
          </XStack>
          {preview === 'home' ? <PrivacyHomeTokenPreview /> : null}
          {preview === 'token' ? <PrivacyTokenDetailsPreview /> : null}
          {preview === 'management' ? (
            <PrivacyAccountManagementPreview />
          ) : null}
          {preview === 'swap' ? <PrivacySwapVerifyPreview /> : null}
        </ScrollView>
      </Page.Body>
    </Page>
  );
}
