import { useEffect, useState } from 'react';

import {
  IconButton,
  SegmentControl,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';

import { SignatureConfirmTestIDs } from '../../testIDs';

import { DataViewer } from './DataViewer';

type IProps = {
  dataGroup: {
    title: string;
    data: string;
    // Still being read: its tab is in place, and its card waits.
    isLoading?: boolean;
  }[];
  showEmptyData?: boolean;
  showCopy?: boolean;
};

function DataViewerTab(props: IProps) {
  const { dataGroup, showEmptyData, showCopy } = props;
  const { copyText } = useClipboard();
  const [activeDataGroupIndex, setActiveDataGroupIndex] = useState(0);

  const items = showEmptyData
    ? dataGroup
    : dataGroup.filter((item) => item.data);

  return (
    <YStack gap="$2.5" testID={SignatureConfirmTestIDs.DataViewerTab}>
      <XStack>
        <XStack gap="$4" flex={1}>
          {items.map((item, index) => (
            <YStack
              key={item.title}
              px="$1"
              mx="$-1"
              userSelect="none"
              borderRadius="$1"
              hoverStyle={{
                bg: '$bgHover',
              }}
              pressStyle={{
                bg: '$bgActive',
              }}
              focusable
              focusVisibleStyle={{
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
                outlineOffset: 0,
              }}
              onPress={() => {
                setActiveDataGroupIndex(index);
              }}
            >
              <SizableText
                size={
                  activeDataGroupIndex === index ? '$bodyMdMedium' : '$bodyMd'
                }
                color={
                  activeDataGroupIndex === index ? '$text' : '$textSubdued'
                }
              >
                {item.title}
              </SizableText>
            </YStack>
          ))}
        </XStack>
        {showCopy ? (
          <IconButton
            testID={SignatureConfirmTestIDs.DataViewerCopy}
            variant="tertiary"
            icon="Copy3Outline"
            size="small"
            onPress={() => {
              copyText(items[activeDataGroupIndex].data);
            }}
          />
        ) : null}
      </XStack>
      <DataViewer
        key={activeDataGroupIndex}
        data={items[activeDataGroupIndex].data}
      />
    </YStack>
  );
}

// The raw data on the new confirm page, pushed in place of the request (S7.2), in mono on a card. Several kinds of data
// (a transaction's) are picked with a segment control over the card; the page's header holds the copy, across from its
// ‹, and copies what the card shows.
function DataViewerPage({
  dataGroup,
  onShownDataChange,
}: {
  dataGroup: IProps['dataGroup'];
  onShownDataChange?: (data: string | undefined) => void;
}) {
  const items = dataGroup.filter((item) => item.data || item.isLoading);
  // Kept by name, so a kind that turns up late never moves the one picked.
  const [activeTitle, setActiveTitle] = useState<string>();
  const active = items.find((item) => item.title === activeTitle) ?? items[0];
  const shownData = active?.data;
  useEffect(() => {
    onShownDataChange?.(shownData);
  }, [onShownDataChange, shownData]);
  return (
    <YStack pt="$4" gap="$3" testID={SignatureConfirmTestIDs.DataViewerTab}>
      {active && items.length > 1 ? (
        <SegmentControl
          fullWidth
          value={active.title}
          options={items.map((item) => ({
            label: item.title,
            value: item.title,
          }))}
          onChange={(value) => setActiveTitle(String(value))}
        />
      ) : null}
      {active ? (
        <YStack
          borderRadius="$3"
          borderCurve="continuous"
          bg="$bgSubdued"
          px="$3.5"
          py="$3"
        >
          {active.data ? (
            <SizableText
              size="$bodySm"
              fontFamily="$monoMedium"
              selectable
              style={{ wordBreak: 'break-all' }}
            >
              {active.data}
            </SizableText>
          ) : (
            <YStack gap="$2" py="$1">
              <Skeleton width="100%" height="$3" radius={8} />
              <Skeleton width="60%" height="$3" radius={8} />
            </YStack>
          )}
        </YStack>
      ) : null}
    </YStack>
  );
}

export { DataViewerTab, DataViewerPage };
