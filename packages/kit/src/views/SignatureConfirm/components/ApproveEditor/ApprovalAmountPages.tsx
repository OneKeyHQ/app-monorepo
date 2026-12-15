import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject, ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { isNil, noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Icon,
  Input,
  Popover,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useTokenApproveAllowance } from '@onekeyhq/kit/src/hooks/useTokenApproveAllowance';
import {
  decodedTxsInitAtom,
  unsignedTxsAtom,
  useSignatureConfirmActions,
  useSignatureConfirmContextData,
  useTokenApproveInfoAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type { IDisplayComponentApprove } from '@onekeyhq/shared/types/signatureConfirm';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import { SignatureConfirmTestIDs } from '../../testIDs';
import { formatExactAmount } from '../../utils/exactAmount';
import { CONFIRM_HAIRLINE_WIDTH } from '../ConfirmSheet/ConfirmModalSize';
import {
  SignatureConfirmMenu,
  SignatureConfirmMenuSave,
  useSignatureConfirmMenuPanelProps,
} from '../SignatureConfirmPage/SignatureConfirmMenu';
import { SignatureConfirmChoice } from '../SignatureConfirmPage/SignatureConfirmRow';

// From here on an amount is taken as unlimited, as today's editor takes it.
const ALLOWANCE_MAX = 10_000_000_000_000;

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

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

// In full, as an approval's leading amount is: a choice names the allowance it sets, so none is rounded or shortened.
function formatTokenAmount(amount: string, symbol: string) {
  return `${formatExactAmount(amount)} ${symbol}`;
}

// What was typed into a word shown in a field (before it, inside it or after it): the input less the word's unchanged
// start and end. An input no longer than the word took nothing new.
function getTypedIntoWord(input: string, word: string) {
  if (input.length <= word.length) {
    return '';
  }
  let start = 0;
  while (start < word.length && input[start] === word[start]) {
    start += 1;
  }
  let end = 0;
  while (
    end < word.length - start &&
    input[input.length - 1 - end] === word[word.length - 1 - end]
  ) {
    end += 1;
  }
  return input.slice(start, input.length - end);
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
  size = '$bodyMd',
}: {
  amount: string;
  isUnlimited?: boolean;
  // An increase (increaseAllowance) is written as what it adds, as the request's amount is.
  isIncrease?: boolean;
  symbol: string;
  size?: ISizableTextProps['size'];
}) {
  const intl = useIntl();
  if (isIncrease) {
    const unlimitedText = `${intl.formatMessage({
      id: ETranslations.swap_page_provider_approve_amount_un_limit,
    })} ${symbol}`;
    return (
      <SizableText size={size} fontVariant={TABULAR_NUMS}>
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
      <SizableText size={size}>
        {`${intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_amount_un_limit,
        })} ${symbol}`}
      </SizableText>
    );
  }
  return (
    <SizableText size={size} fontVariant={TABULAR_NUMS}>
      {formatTokenAmount(amount, symbol)}
    </SizableText>
  );
}

// The request is built again with the amount, as today's editor does. The page is back on screen meanwhile, so its button
// waits from the pick on; and the amount only goes into the request it was picked for, not the next one in a row.
function useUpdateApprovalAmount({
  accountId,
  networkId,
  approval,
}: IApprovalAmountProps) {
  const { store } = useSignatureConfirmContextData();
  const { updateUnsignedTxs, updateDecodedTxsInit } =
    useSignatureConfirmActions().current;
  return useCallback(
    async ({
      allowance,
      isUnlimited,
    }: {
      allowance: string;
      isUnlimited: boolean;
    }) => {
      // One at a time: an amount being built in, or the request being read again, comes first.
      if (!store?.get(decodedTxsInitAtom())) {
        return false;
      }
      const unsignedTxs = store.get(unsignedTxsAtom());
      const isCurrent = () => store.get(unsignedTxsAtom()) === unsignedTxs;
      updateDecodedTxsInit(false);
      try {
        const unsignedTx =
          await backgroundApiProxy.serviceSend.updateUnsignedTx({
            accountId,
            networkId,
            unsignedTx: unsignedTxs[0],
            tokenApproveInfo: {
              allowance,
              isUnlimited,
              approveType: approval.approveType,
            },
          });
        if (isCurrent()) {
          updateUnsignedTxs([unsignedTx]);
        }
        return true;
      } catch (error) {
        // The request is as it was, and read.
        if (isCurrent()) {
          updateDecodedTxsInit(true);
        }
        throw error;
      }
    },
    [
      accountId,
      approval.approveType,
      networkId,
      store,
      updateDecodedTxsInit,
      updateUnsignedTxs,
    ],
  );
}

// What the wallet holds of the token, read as today's editor reads it: the request's own figure when it carries one, else
// fetched.
function useApprovalWalletBalance({
  accountId,
  networkId,
  approval,
}: IApprovalAmountProps) {
  const known = approval.balanceParsed;
  const tokenAddress = approval.token.info.address;
  const { result, isLoading } = usePromiseResult(
    async () => {
      if (!isNil(known)) {
        return known;
      }
      const [details] =
        await backgroundApiProxy.serviceToken.fetchTokensDetails({
          networkId,
          accountId,
          contractList: [tokenAddress],
        });
      return details?.balanceParsed;
    },
    [accountId, known, networkId, tokenAddress],
    { watchLoading: true },
  );
  return {
    balance: known ?? result,
    isLoading: isNil(known) && isLoading !== false,
  };
}

// Wallet balance is one more amount to pick, beside the others: what the wallet holds, never the most an approval can be.
// It is left out where it can't be the allowance: nothing is held; a hold from the unlimited threshold on would turn
// unlimited; below what a swap uses; or the choice before it sets that amount already.
function getWalletBalanceAmount({
  balance,
  swapNeed,
  otherAmount,
}: {
  balance: string | undefined;
  swapNeed?: string;
  otherAmount?: string;
}) {
  if (isNil(balance)) {
    return undefined;
  }
  const balanceBN = new BigNumber(balance);
  if (
    !balanceBN.isFinite() ||
    balanceBN.isLessThanOrEqualTo(0) ||
    balanceBN.isGreaterThanOrEqualTo(ALLOWANCE_MAX) ||
    (swapNeed && balanceBN.isLessThan(swapNeed)) ||
    (otherAmount !== undefined && balanceBN.isEqualTo(otherAmount))
  ) {
    return undefined;
  }
  return balanceBN.toFixed();
}

// The approval's amount, pushed in place of the request (T4.1), as cards like the network fee's choices: what the site
// asked or Custom; a tap on the site's request picks it and goes back, Custom pushes its field over them (T4.2). A swap's
// own approval offers Unlimited, the swap's amount, or Custom (18.1); an increase reads as what it adds.
type IApprovalAmountRow = {
  key: string;
  isSelected: boolean;
  isCustom?: boolean;
  label: string;
  value?: ReactNode;
  onPress: () => void;
};

function useApprovalAmountRows({
  onClose,
  onOpenCustom,
  valueSize,
  ...props
}: IApprovalAmountProps & {
  onClose: () => void;
  onOpenCustom: () => void;
  valueSize: ISizableTextProps['size'];
}): IApprovalAmountRow[] {
  const intl = useIntl();
  const { approval, swapNeed } = props;
  const [{ originalAllowance, originalIsUnlimited }] =
    useTokenApproveInfoAtom();
  const updateAmount = useUpdateApprovalAmount(props);
  const walletBalance = useApprovalWalletBalance(props);
  const symbol = approval.token.info.symbol;
  const isIncrease = isIncreaseApproval(approval);
  const isCurrentUnlimited = isUnlimitedAllowance(
    approval.amountParsed,
    approval.isInfiniteAmount,
  );
  // Wallet balance comes after the choices that set an amount of their own, ahead of Custom; while the balance is read,
  // it holds its place. An increase adds rather than sets, so it has none.
  const getBalanceRow = (
    otherAmount: string | undefined,
    isOtherSelected: boolean,
  ): IApprovalAmountRow | undefined => {
    if (isIncrease) {
      return undefined;
    }
    const label = intl.formatMessage({
      id: ETranslations.global_wallet_balance,
    });
    if (walletBalance.isLoading) {
      return {
        key: 'balance',
        isSelected: false,
        label,
        value:
          valueSize === '$bodyLg' ? <Skeleton.BodyLg /> : <Skeleton.BodyMd />,
        onPress: noop,
      };
    }
    const amount = getWalletBalanceAmount({
      balance: walletBalance.balance,
      swapNeed,
      otherAmount,
    });
    if (!amount) {
      return undefined;
    }
    const isSelected =
      !isOtherSelected &&
      !isCurrentUnlimited &&
      new BigNumber(approval.amountParsed).isEqualTo(amount);
    return {
      key: 'balance',
      isSelected,
      label,
      value: (
        <SizableText size={valueSize} fontVariant={TABULAR_NUMS}>
          {formatTokenAmount(amount, symbol)}
        </SizableText>
      ),
      onPress: () => {
        if (!isSelected) {
          void updateAmount({ allowance: amount, isUnlimited: false });
        }
        onClose();
      },
    };
  };
  // While a custom amount is in use, Custom shows it.
  const customValue = (isSelected: boolean) =>
    isSelected ? (
      <AllowanceText
        amount={approval.amountParsed}
        isUnlimited={approval.isInfiniteAmount}
        isIncrease={isIncrease}
        symbol={symbol}
        size={valueSize}
      />
    ) : null;
  const unlimitedLabel = intl.formatMessage({
    id: ETranslations.swap_page_provider_approve_amount_un_limit,
  });
  let rows: IApprovalAmountRow[];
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
    const balanceRow = getBalanceRow(
      swapNeed,
      isCurrentUnlimited || isSwapOnly,
    );
    const isCustomSelected =
      !isCurrentUnlimited && !isSwapOnly && !balanceRow?.isSelected;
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
          <SizableText size={valueSize} fontVariant={TABULAR_NUMS}>
            {formatTokenAmount(swapNeed, symbol)}
          </SizableText>
        ),
        onPress: pick(false, isSwapOnly),
      },
      ...(balanceRow ? [balanceRow] : []),
      {
        key: 'custom',
        isSelected: isCustomSelected,
        isCustom: true,
        label: intl.formatMessage({ id: ETranslations.content__custom }),
        value: customValue(isCustomSelected),
        onPress: onOpenCustom,
      },
    ];
  } else {
    const isSiteRequest =
      originalAllowance === '' ||
      (isCurrentUnlimited
        ? isUnlimitedAllowance(originalAllowance, originalIsUnlimited)
        : new BigNumber(approval.amountParsed).isEqualTo(originalAllowance));
    const siteAmount = originalAllowance || approval.amountParsed;
    const balanceRow = getBalanceRow(
      isUnlimitedAllowance(siteAmount, originalIsUnlimited)
        ? undefined
        : siteAmount,
      isSiteRequest,
    );
    const isCustomSelected = !isSiteRequest && !balanceRow?.isSelected;
    rows = [
      {
        key: 'site',
        isSelected: isSiteRequest,
        label: intl.formatMessage({
          id: ETranslations.tx_confirm_approval_site_request__title,
        }),
        value: (
          <AllowanceText
            amount={siteAmount}
            isUnlimited={originalIsUnlimited}
            isIncrease={isIncrease}
            symbol={symbol}
            size={valueSize}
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
      ...(balanceRow ? [balanceRow] : []),
      {
        key: 'custom',
        isSelected: isCustomSelected,
        isCustom: true,
        label: intl.formatMessage({ id: ETranslations.content__custom }),
        value: customValue(isCustomSelected),
        onPress: onOpenCustom,
      },
    ];
  }
  return rows;
}

export function ApprovalAmountChoices({
  onClose,
  onOpenCustom,
  ...props
}: IApprovalAmountProps & { onClose: () => void; onOpenCustom: () => void }) {
  const intl = useIntl();
  const rows = useApprovalAmountRows({
    ...props,
    onClose,
    onOpenCustom,
    valueSize: '$bodyLg',
  });
  return (
    <YStack
      role="radiogroup"
      aria-label={intl.formatMessage({
        id: ETranslations.tx_confirm_approval_amount__title,
      })}
      gap="$2"
      mt="$1"
    >
      {rows.map((row) => (
        <SignatureConfirmChoice
          key={row.key}
          label={row.label}
          isSelected={row.isSelected}
          isCustom={row.isCustom}
          value={row.value}
          onPress={row.onPress}
        />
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
  isInMenu,
  ...props
}: IApprovalAmountProps & {
  onSaved: () => void;
  onSaveChange: (save: ITxFeeCustomSave | undefined) => void;
  // In the desktop menu: the library's small field, and Enter saves.
  isInMenu?: boolean;
}) {
  const intl = useIntl();
  const { accountId, networkId, approval, swapNeed } = props;
  const updateAmount = useUpdateApprovalAmount(props);
  const { token } = approval;
  const isIncrease = isIncreaseApproval(approval);
  const minimum = isIncrease ? undefined : swapNeed;
  const [value, setValue] = useState('');
  // From the unlimited threshold on, the field says Unlimited, as today's editor does: read from the amount that is saved,
  // so the field always says what Save takes. An increase adds what is typed; only an approval's own amount turns
  // unlimited.
  const isUnlimitedValue =
    !isIncrease &&
    value !== '' &&
    new BigNumber(value).isGreaterThanOrEqualTo(ALLOWANCE_MAX);
  const unlimitedText = intl.formatMessage({
    id: ETranslations.swap_page_provider_approve_amount_un_limit,
  });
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
    (input: string) => {
      let text = input;
      // Typing anywhere in Unlimited, or over it, starts the number again with what was typed; deleting from it clears
      // the field. An edit the amount can't take leaves it, and the field, as they were.
      if (isUnlimitedValue) {
        text = /^[\d.]+$/.test(input)
          ? input
          : getTypedIntoWord(input, unlimitedText);
      }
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
    [isUnlimitedValue, token.info.decimals, unlimitedText],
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
    const isTaken = await updateAmount({
      allowance: amountBN.toFixed(),
      // An increase adds what is typed; only an approval's own amount turns unlimited.
      isUnlimited:
        !isIncrease && amountBN.isGreaterThanOrEqualTo(ALLOWANCE_MAX),
    });
    if (isTaken) {
      onSaved();
    }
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
  // The field hints at the amount the request carries now, written as it would be typed, as today's editor does.
  const requestAmount = new BigNumber(approval.amountParsed);
  let placeholder = requestAmount.toFixed();
  if (
    isIncrease
      ? !requestAmount.isFinite()
      : isUnlimitedAllowance(approval.amountParsed, approval.isInfiniteAmount)
  ) {
    placeholder = intl.formatMessage({
      id: ETranslations.swap_page_provider_approve_amount_un_limit,
    });
  }
  const minimumText = minimum
    ? intl.formatMessage(
        { id: ETranslations.tx_confirm_approval_swap_minimum__desc },
        { amount: formatTokenAmount(minimum, token.info.symbol) },
      )
    : undefined;
  const field = (
    <Input
      testID={SignatureConfirmTestIDs.ApprovalAmountInput}
      aria-label={intl.formatMessage({
        id: isIncrease
          ? ETranslations.approve_edit_increase_amount
          : ETranslations.tx_confirm_approval_amount__title,
      })}
      autoFocus
      // The library's large field as it is, the token's symbol its unit; in the desktop menu, its small one, as the
      // custom fee's fields there are.
      size={isInMenu ? 'small' : 'large'}
      onSubmitEditing={
        isInMenu
          ? () => {
              void saveRef.current();
            }
          : undefined
      }
      error={isTooLow}
      aria-invalid={isTooLow}
      // Its digits keep one width as they are typed.
      fontVariant={TABULAR_NUMS}
      value={isUnlimitedValue ? unlimitedText : value}
      onChangeText={onChangeText}
      keyboardType="decimal-pad"
      placeholder={placeholder}
      // An amount of the user's own: nothing to fill in or correct.
      autoComplete="off"
      autoCorrect={false}
      spellCheck={false}
      addOns={[{ label: token.info.symbol }]}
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
        borderTopWidth={CONFIRM_HAIRLINE_WIDTH}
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

// The approval's amount as the desktop menu: the site's request (or a swap's own amounts) picked at once; Custom goes
// forward to its field, with a Save of its own.
function ApprovalAmountMenu({
  onClose,
  ...props
}: IApprovalAmountProps & { onClose: () => void }) {
  const intl = useIntl();
  const [isCustomOpen, setIsCustomOpen] = useState(false);
  const [customSave, setCustomSave] = useState<ITxFeeCustomSave>();
  const rows = useApprovalAmountRows({
    ...props,
    onClose,
    onOpenCustom: () => setIsCustomOpen(true),
    valueSize: '$bodyMd',
  });
  return (
    <SignatureConfirmMenu
      label={intl.formatMessage({
        id: ETranslations.tx_confirm_approval_amount__title,
      })}
      items={rows.map((row) => ({
        key: row.key,
        label: row.label,
        isSelected: row.isSelected,
        isCustom: row.isCustom,
        value: row.value,
        onPick: row.onPress,
      }))}
      page={
        isCustomOpen
          ? {
              title: intl.formatMessage({ id: ETranslations.content__custom }),
              content: (
                <YStack pt="$2">
                  <ApprovalAmountCustom
                    {...props}
                    isInMenu
                    onSaved={onClose}
                    onSaveChange={setCustomSave}
                  />
                  <SignatureConfirmMenuSave
                    testID={SignatureConfirmTestIDs.ApprovalAmountCustomSave}
                    isDisabled={!customSave || customSave.isDisabled}
                    onSave={() => customSave?.onSave()}
                  />
                </YStack>
              ),
              onBack: () => setIsCustomOpen(false),
            }
          : undefined
      }
    />
  );
}

// The pressed amount's area reaches 8 past its words; the panel's edge lines up with the words.
const APPROVAL_PANEL_OFFSET = { mainAxis: 8, crossAxis: 8 };

// In the desktop modal, a tap on the approval's amount opens its choices in a panel anchored under the amount. The panel
// keeps its own state, so opening it redraws the panel alone rather than the whole request: the page opens it through
// `openerRef`, with the amount to anchor to.
export function ApprovalAmountPanel({
  openerRef,
  ...props
}: IApprovalAmountProps & {
  openerRef: MutableRefObject<((anchor: HTMLElement) => void) | undefined>;
}) {
  const intl = useIntl();
  const panelProps = useSignatureConfirmMenuPanelProps();
  const [isOpen, setIsOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement>();
  const open = useCallback((element: HTMLElement) => {
    setAnchor(element);
    setIsOpen(true);
  }, []);
  const close = useCallback(() => setIsOpen(false), []);
  openerRef.current = open;
  useEffect(
    () => () => {
      openerRef.current = undefined;
    },
    [openerRef],
  );
  return (
    <Popover
      title={intl.formatMessage({
        id: ETranslations.tx_confirm_approval_amount__title,
      })}
      showHeader={false}
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) {
          close();
        }
      }}
      renderTrigger={null}
      webAnchorElement={anchor}
      placement="bottom-start"
      offset={APPROVAL_PANEL_OFFSET}
      floatingPanelProps={panelProps}
      renderContent={<ApprovalAmountMenu {...props} onClose={close} />}
    />
  );
}
