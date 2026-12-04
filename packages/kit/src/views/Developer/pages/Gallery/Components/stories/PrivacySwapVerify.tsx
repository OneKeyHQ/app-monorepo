import { useCallback, useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  ESwitchSize,
  Icon,
  IconButton,
  Notice,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import { AmountInput } from '@onekeyhq/kit/src/components/AmountInput';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { LocalWalletPasswordAlertContent } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/LocalWalletPasswordAlert';
import { ETranslations } from '@onekeyhq/shared/src/locale';

type IDesign = 'current' | 'redesign';
type IStage = 'pending' | 'verifying' | 'verified';

const SPENDABLE = '0.038';
const AMOUNTS = {
  typical: '0.33880113',
  long: '1234.567890123456',
} as const;
type IAmountKey = keyof typeof AMOUNTS;

const TOKENS = {
  xmr: {
    symbol: 'XMR',
    logoURI: 'https://common.onekey-asset.com/chain/monero.png',
  },
  bnb: {
    symbol: 'BNB',
    logoURI: 'https://uni.onekey-asset.com/static/chain/bsc.png',
  },
};

const noop = () => {};

function PreviewOption<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <XStack gap="$2" flexWrap="wrap" alignItems="center">
      <SizableText size="$bodySmMedium" color="$textSubdued" minWidth={100}>
        {label}
      </SizableText>
      {options.map((option) => (
        <Button
          key={option.value}
          testID={`privacy-swap-verify-${option.value}`}
          size="small"
          variant={value === option.value ? 'primary' : 'tertiary'}
          onPress={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </XStack>
  );
}

function AmountCard({
  direction,
  balance,
}: {
  direction: 'from' | 'to';
  balance: string;
}) {
  const intl = useIntl();
  const themeVariant = useThemeVariant();
  const isFrom = direction === 'from';
  const token = isFrom ? TOKENS.xmr : TOKENS.bnb;
  let bg = '$bgSubdued';
  if (isFrom) {
    bg = themeVariant === 'dark' ? '$gray3' : '$bg';
  }
  return (
    <YStack
      borderRadius="$3"
      pb="$1.5"
      bg={bg}
      borderWidth={isFrom ? 1 : 0}
      borderColor="$borderSubdued"
    >
      <XStack pt="$3.5" px="$3.5">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: isFrom
              ? ETranslations.swap_page_from
              : ETranslations.swap_page_to,
          })}
        </SizableText>
      </XStack>
      <AmountInput
        borderRadius="$0"
        borderWidth="$0"
        footerSize="medium"
        value=""
        onChange={noop}
        balanceProps={{ value: balance }}
        valueProps={{ value: '0.00', currency: '$' }}
        inputProps={{
          height: 40,
          fontSize: getFontSize('$heading4xl'),
          placeholder: '0.0',
          readonly: true,
        }}
        tokenSelectorTriggerProps={{
          selectedTokenImageUri: token.logoURI,
          selectedTokenSymbol: token.symbol,
        }}
        enableMaxAmount={isFrom}
      />
    </YStack>
  );
}

// The Swap page around the notice, with sample figures: the two amount cards,
// the privacy switch, then what SwapXmrPrivacyNotice shows above the button.
function SwapPanel({
  design,
  stage,
  amount,
  showConfirming,
  onVerify,
}: {
  design: IDesign;
  stage: IStage;
  amount: string;
  showConfirming: boolean;
  onVerify: () => Promise<void>;
}) {
  const intl = useIntl();
  const balance =
    stage === 'verified'
      ? new BigNumber(SPENDABLE).plus(amount).toFixed()
      : SPENDABLE;
  return (
    <YStack
      flex={1}
      flexBasis={320}
      minWidth={280}
      maxWidth={420}
      gap="$3"
      testID={`privacy-swap-verify-panel-${design}`}
    >
      <SizableText size="$headingSm">
        {design === 'current' ? 'Current' : 'Redesign'}
      </SizableText>
      <YStack
        p="$4"
        gap="$4"
        bg="$bgApp"
        borderRadius="$4"
        borderWidth={1}
        borderColor="$borderSubdued"
      >
        <YStack gap="$1">
          <AmountCard direction="from" balance={balance} />
          <Stack alignItems="center" my="$-4" zIndex={1}>
            <IconButton
              testID={`privacy-swap-verify-switch-${design}`}
              icon="ArrowBottomOutline"
              size="small"
              variant="secondary"
              disabled
            />
          </Stack>
          <AmountCard direction="to" balance="0.08856" />
        </YStack>
        <XStack alignItems="center" gap="$2">
          <Icon name="AnonymousHiddenOutline" size="$5" color="$iconSubdued" />
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.trade_privacy_mode })}
          </SizableText>
          <Switch
            testID={`privacy-swap-verify-incognito-${design}`}
            size={ESwitchSize.extraSmall}
            value={false}
            onChange={noop}
          />
        </XStack>
        <YStack gap="$2">
          {showConfirming ? (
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
              presentation={design === 'current' ? 'inline' : 'notice'}
              isVerifying={stage === 'verifying'}
              onVerify={onVerify}
              ownerKey={design}
            />
          )}
          <Button
            testID={`privacy-swap-verify-action-${design}`}
            size="large"
            variant="primary"
            borderRadius="$full"
            disabled
          >
            {intl.formatMessage({
              id: ETranslations.swap_page_button_enter_amount,
            })}
          </Button>
        </YStack>
      </YStack>
    </YStack>
  );
}

// Funds that wait for the password are hard to come by on a real wallet, so
// this puts the Swap page in that state with sample figures.
export function PrivacySwapVerifyPreview() {
  const [stage, setStage] = useState<IStage>('pending');
  const [amountKey, setAmountKey] = useState<IAmountKey>('typical');
  const [showConfirming, setShowConfirming] = useState(false);

  useEffect(() => {
    if (stage !== 'verifying') return;
    const timer = setTimeout(() => setStage('verified'), 1500);
    return () => clearTimeout(timer);
  }, [stage]);

  const onVerify = useCallback(async () => setStage('verifying'), []);

  return (
    <YStack gap="$5">
      <YStack bg="$bgCautionSubdued" p="$3" borderRadius="$3" gap="$1">
        <SizableText size="$bodyMdMedium" color="$textCaution">
          Sample data · UI preview
        </SizableText>
        <SizableText size="$bodySm" color="$textSubdued">
          Verify runs a 1.5s sample check. No wallet is read or unlocked.
        </SizableText>
      </YStack>
      <YStack gap="$3">
        <PreviewOption
          label="State"
          value={stage}
          onChange={setStage}
          options={[
            { value: 'pending', label: 'Needs verifying' },
            { value: 'verifying', label: 'Verifying' },
            { value: 'verified', label: 'Verified' },
          ]}
        />
        <PreviewOption
          label="Amount"
          value={amountKey}
          onChange={setAmountKey}
          options={[
            { value: 'typical', label: AMOUNTS.typical },
            { value: 'long', label: AMOUNTS.long },
          ]}
        />
        <PreviewOption
          label="Other notice"
          value={showConfirming ? 'withNotice' : 'alone'}
          onChange={(value) => setShowConfirming(value === 'withNotice')}
          options={[
            { value: 'alone', label: 'None' },
            { value: 'withNotice', label: 'Pending send' },
          ]}
        />
      </YStack>
      <XStack gap="$5" flexWrap="wrap" alignItems="flex-start">
        {(['current', 'redesign'] as const).map((design) => (
          <SwapPanel
            key={design}
            design={design}
            stage={stage}
            amount={AMOUNTS[amountKey]}
            showConfirming={showConfirming}
            onVerify={onVerify}
          />
        ))}
      </XStack>
    </YStack>
  );
}
