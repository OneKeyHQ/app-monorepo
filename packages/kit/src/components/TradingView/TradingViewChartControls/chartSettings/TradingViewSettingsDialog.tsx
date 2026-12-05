import type { ReactNode, RefObject } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  ActionList,
  Button,
  DialogContainer,
  IconButton,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type {
  IActionListItemProps,
  IDialogInstance,
} from '@onekeyhq/components';
import { Footer as DialogFooter } from '@onekeyhq/components/src/composite/Dialog/Footer';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export type ITradingViewSettingsDialogRef = RefObject<IDialogInstance | null>;

export function TradingViewSettingsDialog({
  children,
  dialogRef,
  title,
  testID,
  testIDPrefix,
  isSubmitting = false,
  resetMenuItems,
  onReset,
  onCancel,
  onClose,
  onConfirm,
}: {
  children: (footer: ReactNode) => ReactNode;
  dialogRef?: ITradingViewSettingsDialogRef;
  title: string;
  testID: string;
  testIDPrefix: string;
  isSubmitting?: boolean;
  /** Narrower resets, listed behind a chevron next to the Reset button. */
  resetMenuItems?: IActionListItemProps[];
  onReset: () => void;
  onCancel?: () => void;
  onClose?: () => void;
  onConfirm?: () => boolean | Promise<boolean>;
}) {
  const intl = useIntl();
  const { height: appWindowHeight } = useWindowDimensions();
  // The dialog can open in another window of the page, e.g. a floating chart.
  const windowHeight =
    useHostDocument()?.defaultView?.innerHeight ?? appWindowHeight;
  const { md } = useMedia();
  const resetLabel = intl.formatMessage({ id: ETranslations.global_reset });
  const hasResetMenu = Boolean(resetMenuItems?.length);
  const resetButton = (
    <Button
      testID={`${testIDPrefix}-mock-reset`}
      variant="secondary"
      $md={{ size: 'large' }}
      disabled={isSubmitting}
      onPress={onReset}
      {...(hasResetMenu
        ? { borderTopRightRadius: 0, borderBottomRightRadius: 0 }
        : undefined)}
    >
      {resetLabel}
    </Button>
  );
  const footer = (
    <DialogFooter
      showFooter
      showConfirmButton
      showCancelButton={false}
      footerProps={{
        testID: `${testIDPrefix}-footer`,
        justifyContent: 'flex-end',
        flexShrink: 0,
        pt: '$3',
        pb: '$3',
        borderTopWidth: '$px',
        borderTopColor: '$borderSubdued',
      }}
      onConfirm={async ({ preventClose }) => {
        if ((await onConfirm?.()) === false) {
          preventClose();
        }
      }}
      leadingContent={
        hasResetMenu ? (
          <XStack testID={`${testIDPrefix}-reset-split-button`} gap="$px">
            {resetButton}
            <ActionList
              title={resetLabel}
              placement="top-end"
              disabled={isSubmitting}
              items={resetMenuItems}
              renderTrigger={
                <IconButton
                  testID={`${testIDPrefix}-reset-menu-trigger`}
                  icon="ChevronDownSmallOutline"
                  variant="secondary"
                  // IconButton does not resolve `$md`, unlike Button.
                  size={md ? 'large' : 'medium'}
                  // IconButton ignores Enter and Space unless it opts in.
                  hotKey
                  aria-label={intl.formatMessage({
                    id: ETranslations.more_options,
                  })}
                  borderTopLeftRadius={0}
                  borderBottomLeftRadius={0}
                  disabled={isSubmitting}
                />
              }
            />
          </XStack>
        ) : (
          resetButton
        )
      }
      confirmButtonProps={{
        testID: `${testIDPrefix}-mock-confirm`,
        loading: isSubmitting,
        disabled: isSubmitting,
        flexGrow: 0,
        flexBasis: 'auto',
      }}
    />
  );

  return (
    <DialogContainer
      ref={dialogRef}
      title={title}
      testID={testID}
      floatingPanelProps={{ width: '$160', maxWidth: '$160' }}
      contentContainerProps={{ px: '$0', pb: '$0' }}
      showExitButton={!isSubmitting}
      showFooter={false}
      onOpenAutoFocus={(event) => {
        const container = event.currentTarget;
        // Asks the dialog's own window: one of the page's other windows, e.g.
        // a floating chart's, has classes of its own.
        const view = (container as Node | null)?.ownerDocument?.defaultView;
        if (view && container instanceof view.HTMLElement) {
          event.preventDefault();
          container.tabIndex = -1;
          container.focus({ preventScroll: true });
        }
      }}
      onHeaderCloseButtonPress={onClose}
      onClose={() => Promise.resolve()}
      onCancel={onCancel}
      renderContent={
        <YStack
          testID={`${testIDPrefix}-content-container`}
          height={Math.min(477, Math.max(windowHeight - 107, 0))}
          minHeight={0}
        >
          {children(footer)}
        </YStack>
      }
    />
  );
}
