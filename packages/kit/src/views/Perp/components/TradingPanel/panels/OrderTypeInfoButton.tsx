/* cspell:ignore hoverable */
import { useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { IconButton, Popover, SizableText, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { PerpTestIDs } from '../../../testIDs';

type IOrderTypeInfoOpenMode = 'closed' | 'hover' | 'press';

const ORDER_TYPE_INFO_HOVER_OPTIONS = {
  delay: { open: 250, close: 300 },
} as const;
const ORDER_TYPE_INFO_MOBILE_PANEL_PROPS = {
  w: 360,
} as const;
const ORDER_TYPE_INFO_DESKTOP_PANEL_PROPS = {
  w: 280,
  borderRadius: '$2',
} as const;

function OrderTypeInfoContent({
  description,
  helpUrl,
  onHelpPress,
}: {
  description: string;
  helpUrl?: string;
  onHelpPress?: () => void;
}) {
  const intl = useIntl();
  const handleOpenHelp = useCallback(() => {
    if (helpUrl) {
      openUrlExternal(helpUrl);
      onHelpPress?.();
    }
  }, [helpUrl, onHelpPress]);

  return (
    <YStack>
      <SizableText size="$bodySm" color="$textSubdued">
        {description}
        {helpUrl ? ' ' : null}
        {helpUrl ? (
          <SizableText
            size="$bodySm"
            color="$textSuccess"
            textDecorationLine="underline"
            cursor="pointer"
            onPress={handleOpenHelp}
          >
            {intl.formatMessage({ id: ETranslations.global_learn_more })}
          </SizableText>
        ) : null}
      </SizableText>
    </YStack>
  );
}

export function OrderTypeInfoButton({
  description,
  helpUrl,
  isMobile,
}: {
  description: string;
  helpUrl?: string;
  isMobile: boolean;
}) {
  const [openMode, setOpenMode] = useState<IOrderTypeInfoOpenMode>('closed');
  const openModeRef = useRef<IOrderTypeInfoOpenMode>('closed');

  const updateOpenMode = useCallback((next: IOrderTypeInfoOpenMode) => {
    openModeRef.current = next;
    setOpenMode(next);
  }, []);

  const handleClose = useCallback(() => {
    updateOpenMode('closed');
  }, [updateOpenMode]);

  const handleTriggerPress = useCallback(() => {
    if (openModeRef.current === 'hover') {
      // Promote an active hover preview into a press-opened popover instead of
      // letting Popover's trigger handler toggle it closed.
      updateOpenMode('press');
      return false;
    }
    if (openModeRef.current === 'closed') {
      updateOpenMode('press');
    }
    return undefined;
  }, [updateOpenMode]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        updateOpenMode('closed');
        return;
      }
      if (openModeRef.current === 'closed') {
        updateOpenMode('hover');
      }
    },
    [updateOpenMode],
  );

  const trigger = (
    <IconButton
      testID={PerpTestIDs.OrderTypeInfoButton}
      variant="tertiary"
      size="small"
      icon="InfoCircleOutline"
      iconSize="$4"
      iconProps={{ color: '$iconSubdued' }}
      cursor="pointer"
      onPress={handleTriggerPress}
    />
  );

  const content = (
    <OrderTypeInfoContent
      description={description}
      helpUrl={helpUrl}
      onHelpPress={handleClose}
    />
  );

  return (
    <Popover
      title=""
      showHeader={false}
      open={openMode !== 'closed'}
      onOpenChange={handleOpenChange}
      hoverable={
        isMobile || openMode === 'press' ? false : ORDER_TYPE_INFO_HOVER_OPTIONS
      }
      placement="bottom-end"
      offset={isMobile ? undefined : 6}
      floatingPanelProps={
        isMobile
          ? ORDER_TYPE_INFO_MOBILE_PANEL_PROPS
          : ORDER_TYPE_INFO_DESKTOP_PANEL_PROPS
      }
      renderTrigger={trigger}
      renderContent={
        <YStack px="$4" py={isMobile ? '$4' : '$3'}>
          {content}
        </YStack>
      }
    />
  );
}
