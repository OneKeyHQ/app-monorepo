import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  IconButton,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SignatureConfirmTestIDs } from '../../testIDs';

import { DataViewer } from './DataViewer';

type IProps = {
  dataGroup: {
    title: string;
    data: string;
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

// The raw data on the new confirm page, pushed in place of the request (S7.2): its tabs and a copy button over the data,
// in mono on a card. A single kind of data (a message) has no tabs.
function DataViewerPage({ dataGroup }: { dataGroup: IProps['dataGroup'] }) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const items = dataGroup.filter((item) => item.data);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = items[activeIndex] ?? items[0];
  return (
    <YStack pt="$4" gap="$3" testID={SignatureConfirmTestIDs.DataViewerTab}>
      <XStack alignItems="center" justifyContent="space-between">
        {items.length > 1 ? (
          <XStack role="tablist" gap="$4">
            {items.map((item, index) => {
              const isActive = item === active;
              return (
                <SizableText
                  key={item.title}
                  role="tab"
                  aria-selected={isActive}
                  size={isActive ? '$bodyMdMedium' : '$bodyMd'}
                  color={isActive ? '$text' : '$textSubdued'}
                  userSelect="none"
                  cursor="pointer"
                  py="$3"
                  my="$-3"
                  onPress={() => setActiveIndex(index)}
                >
                  {item.title}
                </SizableText>
              );
            })}
          </XStack>
        ) : (
          <YStack />
        )}
        <IconButton
          testID={SignatureConfirmTestIDs.DataViewerCopy}
          aria-label={intl.formatMessage({ id: ETranslations.global_copy })}
          variant="tertiary"
          icon="Copy3Outline"
          my="$-2"
          mr="$-2"
          disabled={!active}
          onPress={() => {
            if (active) {
              copyText(active.data);
            }
          }}
        />
      </XStack>
      {active ? (
        <YStack
          borderRadius="$3"
          borderCurve="continuous"
          bg="$bgSubdued"
          px="$3.5"
          py="$3"
        >
          <SizableText
            size="$bodySm"
            fontFamily="$monoMedium"
            selectable
            style={{ wordBreak: 'break-all' }}
          >
            {active.data}
          </SizableText>
        </YStack>
      ) : null}
    </YStack>
  );
}

export { DataViewerTab, DataViewerPage };
