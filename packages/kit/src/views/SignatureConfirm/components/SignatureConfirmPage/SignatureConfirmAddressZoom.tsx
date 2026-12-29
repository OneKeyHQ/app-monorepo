import { useCallback, useMemo, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Popover,
  SizableText,
  XStack,
  YStack,
  useClipboard,
  useMedia,
  usePopoverContext,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { SignatureConfirmCopyValue } from './SignatureConfirmCopyValue';
import {
  SignatureConfirmLabelColumn,
  useSignatureConfirmValueAlign,
} from './SignatureConfirmRow';
import {
  ADDRESS_TAIL,
  AddressText,
  FromValue,
  getAddressHead,
  useIsFlaggedAddress,
} from './SignatureConfirmValues';

// Four characters a group from the first, as a card number is written (an 0x starts the first group, only the last can
// be shorter), and four groups a line, every line from the left edge so the groups stand in columns. An EVM address's
// green ends then fall on whole groups, two at each end.
const GROUP = 4;
const GROUPS_PER_LINE = 4;
const ADDRESS_SIZE: ISizableTextProps['size'] = '$heading2xl';

type IAddressGroup = { start: number; text: string };

function ZoomedAddress({
  address,
  isFlagged,
}: Pick<IZoomContent, 'address' | 'isFlagged'>) {
  const head = getAddressHead(address);
  const tailStart = Math.max(head, address.length - ADDRESS_TAIL);
  const groups: IAddressGroup[] = [];
  for (let start = 0; start < address.length; start += GROUP) {
    groups.push({ start, text: address.slice(start, start + GROUP) });
  }
  const lines: IAddressGroup[][] = [];
  for (let index = 0; index < groups.length; index += GROUPS_PER_LINE) {
    lines.push(groups.slice(index, index + GROUPS_PER_LINE));
  }
  // A group's characters, the ends people compare in green as the Receive page writes an address (OK-69803), inside a
  // text whose own color is the subdued one.
  const renderGroup = ({ start, text }: IAddressGroup) => {
    const parts: { text: string; isEnd: boolean }[] = [];
    text.split('').forEach((char, offset) => {
      const index = start + offset;
      const isEnd = index < head || index >= tailStart;
      const last = parts[parts.length - 1];
      if (last && last.isEnd === isEnd) {
        last.text += char;
      } else {
        parts.push({ text: char, isEnd });
      }
    });
    return parts.map((part, index) =>
      part.isEnd ? (
        <SizableText
          key={index}
          size={ADDRESS_SIZE}
          fontFamily="$monoRegular"
          color={isFlagged ? '$text' : '$textInteractive'}
        >
          {part.text}
        </SizableText>
      ) : (
        part.text
      ),
    );
  };
  return (
    <YStack gap="$1">
      {lines.map((line, lineIndex) => (
        <XStack key={lineIndex} gap="$3">
          {line.map((group) => (
            <SizableText
              key={group.start}
              size={ADDRESS_SIZE}
              fontFamily="$monoRegular"
              color="$textSubdued"
            >
              {renderGroup(group)}
            </SizableText>
          ))}
        </XStack>
      ))}
    </YStack>
  );
}

type IZoomContent = {
  // What the address is: the row's label.
  label: string;
  address: string;
  // Whose it is, when the row shows only that (the wallet's own account).
  name?: string;
  // What the row shows under the address (its tags).
  note?: ReactNode;
  // The address has a warning, so its ends stay plain, as on its row.
  isFlagged?: boolean;
  onOpenExplorer?: () => void;
};

function ZoomContent({
  label,
  address,
  name,
  note,
  isFlagged,
  onOpenExplorer,
}: IZoomContent) {
  const intl = useIntl();
  const { md } = useMedia();
  const { copyText } = useClipboard();
  const { closePopover } = usePopoverContext();
  const isSheet = platformEnv.isNative || md;
  // The two share a row while each label fits on one line, and otherwise stand one under the other. The desktop panel
  // splits the row evenly; there a label never breaks and no button is narrower than its label (`minWidth` back from
  // the components' 0 to the browser's `auto`), which is what sends a long one to a row of its own. In a sheet each
  // starts from its words' width (`flex` alone would start both from nothing on a phone and halve the row), so a label
  // breaks only when even a row of its own is too narrow for it.
  const buttonProps = {
    flexGrow: 1,
    flexShrink: 1,
    ...(isSheet
      ? { size: 'large', flexBasis: 'auto', textAlign: 'center' }
      : { size: 'medium', flexBasis: 0, minWidth: 'auto', textEllipsis: true }),
  } as const;
  return (
    // What it is and the address read as one block; the actions stand apart under it.
    <YStack px="$5" pt={isSheet ? '$1' : '$4'} pb="$5" gap="$5">
      <YStack gap="$2">
        {isSheet && !name && !note ? null : (
          <YStack gap="$1">
            {/* A sheet's own header says what it is. */}
            {isSheet ? null : (
              <SizableText size="$headingSm" color="$text">
                {label}
              </SizableText>
            )}
            {name ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                {name}
              </SizableText>
            ) : null}
            {/* Its tags lean left here, as in a column of labels. */}
            {note ? (
              <SignatureConfirmLabelColumn isEnabled>
                {note}
              </SignatureConfirmLabelColumn>
            ) : null}
          </YStack>
        )}
        <ZoomedAddress address={address} isFlagged={isFlagged} />
      </YStack>
      <XStack gap="$2.5" flexWrap="wrap">
        <Button
          testID="address-zoom-copy"
          {...buttonProps}
          variant="primary"
          onPress={() => {
            copyText(address);
            void closePopover?.();
          }}
        >
          {intl.formatMessage({ id: ETranslations.global_copy })}
        </Button>
        {onOpenExplorer ? (
          <Button
            testID="address-zoom-explorer"
            {...buttonProps}
            onPress={() => {
              onOpenExplorer();
              void closePopover?.();
            }}
          >
            {intl.formatMessage({
              id: ETranslations.global_view_in_blockchain_explorer,
            })}
          </Button>
        ) : null}
      </XStack>
    </YStack>
  );
}

// An address opened large from a press on it: a panel under it in the desktop modal, a sheet in a narrow window and on a
// phone. It stands outside the pressed value, so a press inside it never reaches the row.
function useAddressZoom({
  align,
  ...content
}: IZoomContent & { align?: 'left' | 'right' }) {
  const valueAlign = useSignatureConfirmValueAlign();
  const isLeft = (align ?? valueAlign.text) === 'left';
  const [state, setState] = useState<{
    anchor: HTMLElement | null;
    isOpen: boolean;
    // Kept once opened, so it closes with its own animation.
    isMounted: boolean;
  }>({ anchor: null, isOpen: false, isMounted: false });
  const open = useCallback(
    (anchor: HTMLElement | null) =>
      setState({ anchor, isOpen: true, isMounted: true }),
    [],
  );
  const onOpenChange = useCallback(
    (isOpen: boolean) => setState((current) => ({ ...current, isOpen })),
    [],
  );
  const { label, address, name, note, onOpenExplorer } = content;
  const isFlagged = useIsFlaggedAddress(address, content.isFlagged);
  const panelContent = useMemo(
    () => (
      <ZoomContent
        label={label}
        address={address}
        name={name}
        note={note}
        isFlagged={isFlagged}
        onOpenExplorer={onOpenExplorer}
      />
    ),
    [address, isFlagged, label, name, note, onOpenExplorer],
  );
  const panel = state.isMounted ? (
    <Popover
      title={label}
      open={state.isOpen}
      onOpenChange={onOpenChange}
      renderTrigger={null}
      webAnchorElement={state.anchor ?? undefined}
      placement={isLeft ? 'bottom-start' : 'bottom-end'}
      renderContent={panelContent}
    />
  ) : null;
  return { open, panel };
}

// An address on a row: pressed, it opens large to read and to copy; ↗ beside it shows it in the explorer.
export function SignatureConfirmAddressValue({
  label,
  address,
  onOpenExplorer,
  align,
  lineHeight,
  note,
  noteGap,
  isFlagged,
  children,
}: Pick<
  ComponentProps<typeof SignatureConfirmCopyValue>,
  'label' | 'onOpenExplorer' | 'align' | 'lineHeight' | 'note' | 'noteGap'
> & {
  address: string;
  // The address has a warning, such as a risk tag under it.
  isFlagged?: boolean;
  // The address as the row shows it; its own text by default.
  children?: ReactNode;
}) {
  const intl = useIntl();
  const zoom = useAddressZoom({
    label,
    address,
    note,
    isFlagged,
    onOpenExplorer,
    align,
  });
  return (
    <>
      <SignatureConfirmCopyValue
        label={label}
        text={address}
        copyLabel={intl.formatMessage({
          id: ETranslations.global_copy_address,
        })}
        onOpenExplorer={onOpenExplorer}
        align={align}
        lineHeight={lineHeight}
        note={note}
        noteGap={noteGap}
        onZoom={zoom.open}
      >
        {children ?? (
          <AddressText address={address} align={align} isFlagged={isFlagged} />
        )}
      </SignatureConfirmCopyValue>
      {zoom.panel}
    </>
  );
}

// The wallet's own account: its name on the row; pressed, its address opens large under the name, and shows in the
// explorer as the page's other addresses do (unless the network hides its explorer).
export function SignatureConfirmAccountValue({
  accountId,
  networkId,
  label,
  spendAddress,
  usedAddress,
  onOpenExplorer,
}: {
  accountId: string;
  networkId: string;
  label: string;
  // The address this request spends from, when it isn't the account's own (Zcash's shielded one): it is the one shown
  // and copied, so the account's public address is never handed out for a private payment. Null while it isn't known
  // (still read, or unavailable): the row then names the account and offers no address at all.
  spendAddress?: string | null;
  // The account's address a transaction used, when the account holds many (a Bitcoin account's receive and change
  // addresses): shown, copied and looked up in place of its current one. Null when it used several: the row then
  // names the account alone.
  usedAddress?: string | null;
  onOpenExplorer?: (address: string) => void;
}) {
  const intl = useIntl();
  const valueAlign = useSignatureConfirmValueAlign();
  const { account, wallet, vaultSettings } = useAccountData({
    accountId,
    networkId,
    walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
  });
  const address =
    spendAddress === null || usedAddress === null
      ? ''
      : spendAddress ||
        usedAddress ||
        account?.addressDetail?.displayAddress ||
        account?.address ||
        '';
  const name = [wallet?.name, account?.name].filter(Boolean).join(' / ');
  // A shielded address has no page in an explorer, and isn't sent to one.
  const openExplorer = useMemo(
    () =>
      address &&
      !spendAddress &&
      onOpenExplorer &&
      !vaultSettings?.hideBlockExplorer
        ? () => onOpenExplorer(address)
        : undefined,
    [address, onOpenExplorer, spendAddress, vaultSettings?.hideBlockExplorer],
  );
  const zoom = useAddressZoom({
    label,
    address,
    name,
    onOpenExplorer: openExplorer,
    align: valueAlign.text,
  });
  const value = <FromValue accountId={accountId} networkId={networkId} />;
  if (!address) {
    return value;
  }
  return (
    <>
      <SignatureConfirmCopyValue
        label={label}
        text={address}
        copyLabel={intl.formatMessage({
          id: ETranslations.global_copy_address,
        })}
        onZoom={zoom.open}
      >
        {value}
      </SignatureConfirmCopyValue>
      {zoom.panel}
    </>
  );
}
