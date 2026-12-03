import { memo } from 'react';

import { useIntl } from 'react-intl';

import type { ISizableTextProps } from '@onekeyhq/components';
import {
  IconButton,
  Popover,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { openExplorerAddressUrl } from '../../utils/explorerUtils';

type IProps = {
  address: string;
  networkId: string;
  showShortAddress?: boolean;
  fullAddressPopover?: 'address' | 'addressWithActions';
  showCopy?: boolean;
  showExternalLink?: boolean;
  addressStyleProps?: ISizableTextProps;
};

function ContractAddressView(props: IProps) {
  const {
    address,
    networkId,
    showShortAddress,
    fullAddressPopover,
    showCopy,
    showExternalLink,
    addressStyleProps,
  } = props;

  const intl = useIntl();

  const { copyText } = useClipboard();

  const addressText = (
    <SizableText
      size="$bodyMdMedium"
      fontFamily="$monoMedium"
      {...addressStyleProps}
    >
      {showShortAddress
        ? accountUtils.shortenAddress({
            address,
            leadingLength: 6,
            trailingLength: 4,
          })
        : address}
    </SizableText>
  );

  const actions = (
    <>
      {showCopy ? (
        <IconButton
          testID="approval-list-view-intl-icon-btn"
          title={intl.formatMessage({ id: ETranslations.global_copy })}
          variant="tertiary"
          icon="Copy3Outline"
          iconColor="$iconSubdued"
          size="small"
          onPress={() => {
            copyText(address);
          }}
        />
      ) : null}
      {showExternalLink ? (
        <IconButton
          testID="approval-list-view-icon-btn"
          title={intl.formatMessage({
            id: ETranslations.global_view_in_blockchain_explorer,
          })}
          variant="tertiary"
          icon="OpenOutline"
          iconColor="$iconSubdued"
          size="small"
          onPress={() =>
            openExplorerAddressUrl({
              networkId,
              address,
              openInExternal: true,
            })
          }
        />
      ) : null}
    </>
  );

  return (
    <XStack alignItems="center" gap="$1">
      {fullAddressPopover ? (
        <Popover
          title={intl.formatMessage({ id: ETranslations.global_address })}
          renderTrigger={addressText}
          renderContent={
            <YStack p="$4" gap="$2">
              <SizableText size="$bodySm" fontFamily="$monoMedium" selectable>
                {address}
              </SizableText>
              {fullAddressPopover === 'addressWithActions' ? (
                <XStack alignItems="center" gap="$1">
                  {actions}
                </XStack>
              ) : null}
            </YStack>
          }
        />
      ) : (
        addressText
      )}
      {fullAddressPopover === 'addressWithActions' ? null : actions}
    </XStack>
  );
}

export default memo(ContractAddressView);
