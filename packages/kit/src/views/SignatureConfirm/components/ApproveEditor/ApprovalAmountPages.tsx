import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  Input,
  NumberSizeableText,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useTokenApproveAllowance } from '@onekeyhq/kit/src/hooks/useTokenApproveAllowance';
import {
  useSignatureConfirmActions,
  useTokenApproveInfoAtom,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type { IDisplayComponentApprove } from '@onekeyhq/shared/types/signatureConfirm';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import { SignatureConfirmTestIDs } from '../../testIDs';
import { getSignatureConfirmPressProps } from '../SignatureConfirmPage/SignatureConfirmRow';

// From here on an amount is taken as unlimited, as today's editor takes it.
const ALLOWANCE_MAX = 10_000_000_000_000;

type IApprovalAmountProps = {
  accountId: string;
  networkId: string;
  approval: IDisplayComponentApprove;
  // The wallet's own approval before a swap: the amount the swap uses. The choices are then Unlimited, this swap only,
  // or Custom no lower than it (18.1, 18.1b).
  swapNeed?: string;
};

function isIncreaseApproval(approval: IDisplayComponentApprove) {
  return (
    approval.approveType === EApproveType.IncreaseAllowance ||
    approval.approveType === EApproveType.IncreaseApproval
  );
}

function formatTokenAmount(amount: string, symbol: string) {
  return numberFormat(amount, {
    formatter: 'balance',
    formatterOptions: { tokenSymbol: symbol },
  });
}

function isUnlimitedAllowance(amount: string, isUnlimited?: boolean) {
  const amountBN = new BigNumber(amount);
  return (
    Boolean(isUnlimited) ||
    !amountBN.isFinite() ||
    amountBN.isGreaterThanOrEqualTo(ALLOWANCE_MAX)
  );
}

function AllowanceText({
  amount,
  isUnlimited,
  isIncrease,
  symbol,
}: {
  amount: string;
  isUnlimited?: boolean;
  // An increase (increaseAllowance) is written as what it adds, as the request's amount is.
  isIncrease?: boolean;
  symbol: string;
}) {
  const intl = useIntl();
  if (isIncrease) {
    const unlimitedText = `${intl.formatMessage({
      id: ETranslations.swap_page_provider_approve_amount_un_limit,
    })} ${symbol}`;
    return (
      <SizableText size="$bodyMd">
        {`+${
          new BigNumber(amount).isFinite()
            ? formatTokenAmount(amount, symbol)
            : unlimitedText
        }`}
      </SizableText>
    );
  }
  if (isUnlimitedAllowance(amount, isUnlimited)) {
    return (
      <SizableText size="$bodyMd">
        {`${intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_amount_un_limit,
        })} ${symbol}`}
      </SizableText>
    );
  }
  return (
    <NumberSizeableText
      size="$bodyMd"
      formatter="balance"
      formatterOptions={{ tokenSymbol: symbol }}
    >
      {amount}
    </NumberSizeableText>
  );
}

// The request is built again with the amount, as today's editor does.
function useUpdateApprovalAmount({
  accountId,
  networkId,
  approval,
}: IApprovalAmountProps) {
  const [unsignedTxs] = useUnsignedTxsAtom();
  const { updateUnsignedTxs } = useSignatureConfirmActions().current;
  return useCallback(
    async ({
      allowance,
      isUnlimited,
    }: {
      allowance: string;
      isUnlimited: boolean;
    }) => {
      const unsignedTx = await backgroundApiProxy.serviceSend.updateUnsignedTx({
        accountId,
        networkId,
        unsignedTx: unsignedTxs[0],
        tokenApproveInfo: {
          allowance,
          isUnlimited,
          approveType: approval.approveType,
        },
      });
      updateUnsignedTxs([unsignedTx]);
    },
    [
      accountId,
      approval.approveType,
      networkId,
      unsignedTxs,
      updateUnsignedTxs,
    ],
  );
}

function ChoiceChevron() {
  return (
    <Icon
      name="ChevronRightSmallOutline"
      size="$5"
      color="$iconSubdued"
      mr="$-1.5"
    />
  );
}

// The approval's amount, pushed in place of the request (T4.1): what the site asked or Custom; a tap on the site's request
// picks it and goes back, Custom pushes its field over them (T4.2). A swap's own approval offers Unlimited, the swap's
// amount, or Custom (18.1); an increase reads as what it adds.
export function ApprovalAmountChoices({
  onClose,
  onOpenCustom,
  ...props
}: IApprovalAmountProps & { onClose: () => void; onOpenCustom: () => void }) {
  const intl = useIntl();
  const { approval, swapNeed } = props;
  const [{ originalAllowance, originalIsUnlimited }] =
    useTokenApproveInfoAtom();
  const updateAmount = useUpdateApprovalAmount(props);
  const symbol = approval.token.info.symbol;
  const isIncrease = isIncreaseApproval(approval);
  const isCurrentUnlimited = isUnlimitedAllowance(
    approval.amountParsed,
    approval.isInfiniteAmount,
  );
  const customValue = (isSelected: boolean) => (
    <XStack alignItems="center" gap="$3">
      {isSelected ? (
        <AllowanceText
          amount={approval.amountParsed}
          isUnlimited={approval.isInfiniteAmount}
          isIncrease={isIncrease}
          symbol={symbol}
        />
      ) : null}
      <ChoiceChevron />
    </XStack>
  );
  const unlimitedLabel = intl.formatMessage({
    id: ETranslations.swap_page_provider_approve_amount_un_limit,
  });
  let rows: {
    key: string;
    isSelected: boolean;
    label: string;
    value?: ReactNode;
    onPress: () => void;
  }[];
  if (swapNeed && !isIncrease) {
    const isSwapOnly =
      !isCurrentUnlimited &&
      new BigNumber(approval.amountParsed).isEqualTo(swapNeed);
    const pick = (isUnlimited: boolean, isSelected: boolean) => () => {
      if (!isSelected) {
        void updateAmount({ allowance: swapNeed, isUnlimited });
      }
      onClose();
    };
    rows = [
      {
        key: 'unlimited',
        isSelected: isCurrentUnlimited,
        label: unlimitedLabel,
        onPress: pick(true, isCurrentUnlimited),
      },
      {
        key: 'swap',
        isSelected: isSwapOnly,
        label: intl.formatMessage({
          id: ETranslations.tx_confirm_approval_this_swap_only__title,
        }),
        value: (
          <SizableText size="$bodyMd">
            {formatTokenAmount(swapNeed, symbol)}
          </SizableText>
        ),
        onPress: pick(false, isSwapOnly),
      },
      {
        key: 'custom',
        isSelected: !isCurrentUnlimited && !isSwapOnly,
        label: intl.formatMessage({ id: ETranslations.content__custom }),
        value: customValue(!isCurrentUnlimited && !isSwapOnly),
        onPress: onOpenCustom,
      },
    ];
  } else {
    const isSiteRequest =
      originalAllowance === '' ||
      (isCurrentUnlimited
        ? isUnlimitedAllowance(originalAllowance, originalIsUnlimited)
        : new BigNumber(approval.amountParsed).isEqualTo(originalAllowance));
    rows = [
      {
        key: 'site',
        isSelected: isSiteRequest,
        label: intl.formatMessage({
          id: ETranslations.tx_confirm_approval_site_request__title,
        }),
        value: (
          <AllowanceText
            amount={originalAllowance || approval.amountParsed}
            isUnlimited={originalIsUnlimited}
            isIncrease={isIncrease}
            symbol={symbol}
          />
        ),
        onPress: () => {
          if (!isSiteRequest) {
            void updateAmount({
              allowance: originalAllowance,
              isUnlimited: originalIsUnlimited,
            });
          }
          onClose();
        },
      },
      {
        key: 'custom',
        isSelected: !isSiteRequest,
        label: intl.formatMessage({ id: ETranslations.content__custom }),
        value: customValue(!isSiteRequest),
        onPress: onOpenCustom,
      },
    ];
  }
  return (
    <YStack
      role="radiogroup"
      aria-label={intl.formatMessage({
        id: ETranslations.tx_confirm_approval_amount__title,
      })}
      mt="$-2"
      mb="$-2"
    >
      {rows.map((row, index) => (
        <YStack key={row.key}>
          {index > 0 ? (
            <YStack
              height={StyleSheet.hairlineWidth}
              ml="$8"
              bg="$borderSubdued"
            />
          ) : null}
          <XStack
            {...getSignatureConfirmPressProps(row.onPress)}
            // Custom is one of the choices too: checked while a custom amount is in use, even though it opens its field.
            role="radio"
            aria-checked={row.isSelected}
            tabIndex={0}
            alignItems="center"
            gap="$3"
            py="$3.5"
            mx="$-2"
            px="$2"
            borderRadius="$2"
            borderCurve="continuous"
          >
            <YStack width="$5">
              {row.isSelected ? (
                <Icon name="CheckLargeOutline" size="$5" color="$icon" />
              ) : null}
            </YStack>
            <SizableText
              flex={1}
              minWidth={0}
              size={row.isSelected ? '$bodyLgMedium' : '$bodyLg'}
            >
              {row.label}
            </SizableText>
            {row.value}
          </XStack>
        </YStack>
      ))}
    </YStack>
  );
}

// Custom, pushed over the choices (T4.2): any amount, the number pad up at once; the page's footer carries Save, on once
// there is a number. A swap's own approval can't go below what the swap uses, and the line under the field says so
// (18.1b); an increase adds to the current allowance and shows where it ends up.
export function ApprovalAmountCustom({
  onSaved,
  onSaveChange,
  ...props
}: IApprovalAmountProps & {
  onSaved: () => void;
  onSaveChange: (save: ITxFeeCustomSave | undefined) => void;
}) {
  const intl = useIntl();
  const { accountId, networkId, approval, swapNeed } = props;
  const updateAmount = useUpdateApprovalAmount(props);
  const { token } = approval;
  const isIncrease = isIncreaseApproval(approval);
  const minimum = isIncrease ? undefined : swapNeed;
  const [value, setValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const { allowanceParsed, isLoading } = useTokenApproveAllowance({
    enabled: true,
    accountId,
    networkId,
    tokenAddress: token.info.address,
    spender: approval.spender,
  });
  // A rebasing token's allowance comes on its raw basis; it is shown, and added to, on the display basis, as the
  // approval row does.
  const currentAllowance = useMemo(
    () =>
      tokenRebaseUtils.applyBalanceMultiplier({
        amount: allowanceParsed ?? undefined,
        balanceMultiplier: tokenRebaseUtils.pickBalanceMultiplier(token),
      }),
    [allowanceParsed, token],
  );
  const isAllowanceLoading = isLoading !== false;
  // A lookup that failed leaves the allowance unknown, never 0.
  const isAllowanceUnknown = !isAllowanceLoading && !currentAllowance;

  const onChangeText = useCallback(
    (text: string) => {
      if (text === '') {
        setValue('');
        return;
      }
      const decimals = token.info.decimals;
      const pattern =
        decimals > 0 ? new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`) : /^\d*$/;
      if (pattern.test(text)) {
        setValue(text);
      }
    },
    [token.info.decimals],
  );

  const isTooLow = Boolean(
    minimum && value !== '' && new BigNumber(value).isLessThan(minimum),
  );
  const isValid = value !== '' && new BigNumber(value).isFinite() && !isTooLow;
  const save = useCallback(async () => {
    const amountBN = new BigNumber(value);
    if (
      value === '' ||
      !amountBN.isFinite() ||
      (minimum && amountBN.isLessThan(minimum))
    ) {
      return;
    }
    await updateAmount({
      allowance: amountBN.toFixed(),
      // An increase adds what is typed; only an approval's own amount turns unlimited.
      isUnlimited:
        !isIncrease && amountBN.isGreaterThanOrEqualTo(ALLOWANCE_MAX),
    });
    onSaved();
  }, [isIncrease, minimum, onSaved, updateAmount, value]);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    onSaveChange({
      isDisabled: !isValid,
      onSave: () => {
        void saveRef.current();
      },
    });
  }, [isValid, onSaveChange]);
  useEffect(() => () => onSaveChange(undefined), [onSaveChange]);

  const finalAllowance = currentAllowance
    ? new BigNumber(currentAllowance)
        .plus(new BigNumber(value).isFinite() ? value : 0)
        .toFixed()
    : undefined;
  const unknownText = intl.formatMessage({ id: ETranslations.global_unknown });
  const minimumText = minimum
    ? intl.formatMessage(
        { id: ETranslations.tx_confirm_approval_swap_minimum__desc },
        { amount: formatTokenAmount(minimum, token.info.symbol) },
      )
    : undefined;
  let borderColor = '$transparent';
  if (isTooLow) {
    borderColor = '$borderCritical';
  } else if (isFocused) {
    borderColor = '$borderActive';
  }

  const field = (
    <Input
      testID={SignatureConfirmTestIDs.ApprovalAmountInput}
      aria-label={intl.formatMessage({
        id: isIncrease
          ? ETranslations.approve_edit_increase_amount
          : ETranslations.tx_confirm_approval_amount__title,
      })}
      autoFocus
      aria-invalid={isTooLow}
      value={value}
      onChangeText={onChangeText}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      keyboardType="decimal-pad"
      placeholder="0"
      size="large"
      h={60}
      py="$0"
      pl="$0"
      pr="$0"
      fontSize={28}
      fontWeight="600"
      containerProps={{
        h: 64,
        borderRadius: '$4',
        bg: '$bgStrong',
        borderWidth: 2,
        borderColor,
      }}
      leftAddOnProps={{
        renderContent: (
          <XStack h="100%" alignItems="center" pl="$4" pr="$3">
            <Token
              size="md"
              tokenImageUri={token.info.logoURI}
              networkId={approval.networkId ?? token.info.networkId}
            />
          </XStack>
        ),
      }}
      addOns={[
        {
          renderContent: (
            <XStack h="100%" alignItems="center" pl="$3" pr="$4">
              <SizableText size="$bodyLgMedium" color="$textSubdued">
                {token.info.symbol}
              </SizableText>
            </XStack>
          ),
        },
      ]}
    />
  );

  return (
    <YStack gap="$4">
      {minimumText ? (
        <YStack gap="$2">
          {field}
          {/* What is allowed; short of it, the same words turn red behind a mark, so it isn't told by color alone. */}
          <XStack gap="$1" alignItems="flex-start">
            {isTooLow ? (
              <Icon
                name="ErrorOutline"
                size="$4"
                color="$iconCritical"
                mt="$0.5"
              />
            ) : null}
            <SizableText
              flexShrink={1}
              size="$bodySm"
              color={isTooLow ? '$textCritical' : '$textSubdued'}
            >
              {minimumText}
            </SizableText>
          </XStack>
        </YStack>
      ) : (
        field
      )}
      <YStack
        pt="$1"
        borderTopWidth={StyleSheet.hairlineWidth}
        borderTopColor="$borderSubdued"
      >
        <XStack
          alignItems="center"
          justifyContent="space-between"
          gap="$4"
          py="$3"
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.approve_edit_current_allowance,
            })}
          </SizableText>
          {isAllowanceLoading ? <Skeleton.BodyMd /> : null}
          {isAllowanceUnknown ? (
            <SizableText size="$bodyMd">{unknownText}</SizableText>
          ) : null}
          {currentAllowance && !isAllowanceLoading ? (
            <AllowanceText
              amount={currentAllowance}
              symbol={token.info.symbol}
            />
          ) : null}
        </XStack>
        {isIncrease ? (
          <XStack
            alignItems="center"
            justifyContent="space-between"
            gap="$4"
            py="$3"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.approve_edit_final_allowance,
              })}
            </SizableText>
            {isAllowanceLoading ? <Skeleton.BodyMd /> : null}
            {isAllowanceUnknown ? (
              <SizableText size="$bodyMd">{unknownText}</SizableText>
            ) : null}
            {finalAllowance && !isAllowanceLoading ? (
              <AllowanceText
                amount={finalAllowance}
                symbol={token.info.symbol}
              />
            ) : null}
          </XStack>
        ) : null}
      </YStack>
    </YStack>
  );
}
