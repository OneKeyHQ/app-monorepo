import { useIntl } from 'react-intl';

import { IconButton, Page, XStack } from '@onekeyhq/components';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import { getTransferCopy } from '../transfer/transferCopy';
import { TransferTotals } from '../transfer/TransferTotals';

import type { IPreviewSelection } from '../usePreviewSelection';

export function PreviewFooter({
  selection,
  onNext,
  busy,
}: {
  selection: IPreviewSelection;
  onNext: () => void;
  busy?: boolean;
}) {
  const { locale } = useIntl();
  const copy = getKeylessMigrationCopy(locale).preview;
  const { selected, skipped, undo } = selection;
  const undoTitle = selection.canUndo ? copy.undo : copy.restoreAll;
  return (
    <Page.FooterActions
      gap="$2"
      onConfirm={onNext}
      onConfirmText={copy.estimate}
      confirmButtonProps={{
        disabled: !selected.length || busy,
        loading: busy,
        testID: 'keyless-migration-preview-next-btn',
      }}
    >
      <XStack
        $gtMd={{ flex: 1, maxHeight: 38 }}
        minWidth={0}
        alignItems="center"
        gap="$1"
      >
        <TransferTotals
          copy={getTransferCopy(locale)}
          items={selected}
          total={selection.items.length}
        />
        {skipped.length ? (
          <IconButton
            variant="tertiary"
            size="small"
            testID="preview-undo"
            icon="UndoOutline"
            title={undoTitle}
            accessibilityLabel={undoTitle}
            onPress={undo}
          />
        ) : null}
      </XStack>
    </Page.FooterActions>
  );
}
