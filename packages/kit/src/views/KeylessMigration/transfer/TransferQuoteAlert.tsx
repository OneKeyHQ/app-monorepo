import { Dialog, IconButton } from '@onekeyhq/components';

import type { ITransferCopy } from './transferCopy';

type ITransferQuoteAlertProps = {
  testID: string;
  copy: ITransferCopy;
  refreshing?: boolean;
  disabled?: boolean;
  notice?: string;
  downgraded?: boolean;
  onDismissNotice?: () => void;
  refresh?: {
    count: number;
    selected: boolean;
    ttlMs: number;
    onConfirm: () => void;
  };
};

export function TransferQuoteAlert({
  testID,
  copy,
  refreshing,
  disabled,
  notice,
  downgraded,
  onDismissNotice,
  refresh,
}: ITransferQuoteAlertProps) {
  const warning = !!refresh || downgraded;
  const title = refresh ? copy.quoteStaleHint : copy.quoteChanged;
  const label = refreshing ? copy.refreshingQuotes : title;
  return (
    <IconButton
      testID={testID}
      icon={warning ? 'ErrorOutline' : 'InfoCircleOutline'}
      iconProps={{ color: warning ? '$iconCaution' : '$iconSubdued' }}
      m={0}
      $md={{ width: 44, height: 44 }}
      variant="tertiary"
      title={label}
      accessibilityLabel={label}
      loading={!!refreshing}
      disabled={disabled || !!refreshing}
      onPress={() => {
        Dialog.show({
          title,
          description: [
            notice,
            refresh
              ? copy.quoteRefreshScope(
                  refresh.count,
                  refresh.selected,
                  refresh.ttlMs / 1000,
                )
              : undefined,
          ]
            .filter(Boolean)
            .join('\n\n'),
          showCancelButton: !!refresh,
          onCancelText: copy.cancel,
          onConfirmText: refresh ? copy.recheck : copy.close,
          onConfirm: refresh?.onConfirm,
          onClose: notice && !refresh ? onDismissNotice : undefined,
        });
      }}
    />
  );
}
