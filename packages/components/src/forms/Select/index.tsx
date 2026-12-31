import { useCallback, useContext, useMemo, useRef, useState } from 'react';

import { Keyboard } from 'react-native';

import { useOverlayWidthClass } from '@onekeyhq/components/src/hooks/useOverlayWidthClass';
import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';
import { withStaticProperties } from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { Popover, Trigger } from '../../actions';
import { ListView, SectionList } from '../../layouts';
import { Heading, Icon, SizableText, Stack, XStack } from '../../primitives';
import { assertOverlayProps } from '../../shared/assertOverlayProps';
import { Input } from '../Input';

import { SelectContext } from './context';
import {
  SELECT_SEARCHABLE_PANEL_HEIGHT,
  SelectSearchableList,
} from './SelectSearchableList';
import { isSelectSearchSheet } from './selectSearchPresentation';

import type { IContextType } from './context';
import type {
  ISelectItem,
  ISelectItemProps,
  ISelectProps,
  ISelectRenderTriggerProps,
  ISelectSection,
  ISelectTriggerProps,
} from './type';
import type { IListViewProps } from '../../layouts';
import type { GestureResponderEvent } from 'react-native';

const useTriggerItem = (value: string | number | undefined | boolean) => {
  const { sections, items } = useContext(SelectContext);
  return useMemo(() => {
    if (!value) {
      return undefined;
    }

    if (sections) {
      for (let i = 0; i < sections.length; i += 1) {
        const section = sections[i];
        for (let j = 0; j < section.data.length; j += 1) {
          const item = section.data[j];
          if (item.value === value) {
            return item;
          }
        }
      }
    }

    if (items) {
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.value === value) {
          return item;
        }
      }
    }

    return undefined;
  }, [items, sections, value]);
};

function SelectTrigger({ renderTrigger }: ISelectTriggerProps) {
  const { changeOpenStatus, value, placeholder, disabled, labelInValue } =
    useContext(SelectContext);

  const handleTriggerPressed = useCallback(() => {
    if (platformEnv.isNative && Keyboard.isVisible()) {
      Keyboard.dismiss();
      setTimeout(() => {
        changeOpenStatus?.(true);
      }, 100);
    } else {
      changeOpenStatus?.(true);
    }
  }, [changeOpenStatus]);
  const renderTriggerOnPress = useCallback(
    (event: GestureResponderEvent) => {
      handleTriggerPressed();
      event.stopPropagation();
    },
    [handleTriggerPressed],
  );
  const renderValue = labelInValue
    ? (value as ISelectItem)?.value
    : (value as string);
  const item = useTriggerItem(renderValue);
  return (
    <Trigger
      testID="select-trigger"
      onPress={handleTriggerPressed}
      disabled={disabled}
    >
      {renderTrigger({
        onPress: renderTriggerOnPress,
        value: renderValue,
        label: item?.label ?? '',
        labelComponent: item?.labelComponent,
        placeholder,
        disabled,
      })}
    </Trigger>
  );
}

const selectItemGtMdStyle = {
  size: '$bodyMd' as const,
};

function SelectItemView({
  label,
  labelComponent,
  description,
}: Pick<ISelectItem, 'label' | 'labelComponent' | 'description'>) {
  return (
    <>
      {labelComponent ?? (
        <SizableText
          size="$bodyLg"
          $gtMd={selectItemGtMdStyle}
          numberOfLines={2}
        >
          {label}
        </SizableText>
      )}
      {description ? (
        <SizableText
          mt="$0.5"
          size="$bodyMd"
          color="$textSubdued"
          numberOfLines={2}
        >
          {description}
        </SizableText>
      ) : null}
    </>
  );
}

const selectItemMdStyle = {
  py: '$2.5' as const,
  borderRadius: '$3' as const,
};

const selectItemHoverStyle = { bg: '$bgHover' as const };
const selectItemPressStyle = { bg: '$bgActive' as const };

function SelectItem({
  onSelect,
  value,
  label,
  labelComponent,
  paddingHorizontal,
  leading,
  selectedValue,
  description,
  disabled,
  testID = '',
}: ISelectItemProps) {
  const { md } = useMedia();
  const handleSelect = useCallback(() => {
    if (disabled) return;
    onSelect({
      value,
      label,
    });
  }, [disabled, label, onSelect, value]);
  return useMemo(
    () => (
      <XStack
        key={String(value)}
        px={paddingHorizontal ?? '$2'}
        py="$1.5"
        borderRadius="$2"
        $md={selectItemMdStyle}
        borderCurve="continuous"
        opacity={disabled ? 0.5 : 1}
        hoverStyle={disabled ? undefined : selectItemHoverStyle}
        pressStyle={disabled ? undefined : selectItemPressStyle}
        onPress={handleSelect}
        testID={testID}
        accessibilityLabel={labelComponent ? label : undefined}
        alignItems="center"
        cursor={!platformEnv.isNative && disabled ? 'not-allowed' : undefined}
      >
        {leading ? (
          <Stack alignContent="center" justifyContent="center" pr="$3">
            {leading}
          </Stack>
        ) : null}
        <Stack flex={1} userSelect="none">
          <SelectItemView
            label={label}
            labelComponent={labelComponent}
            description={description}
          />
        </Stack>
        {selectedValue === value ? (
          <Icon
            flexShrink={0}
            ml="$2"
            alignSelf="center"
            name="CheckLargeOutline"
            size="$4"
            color="$iconActive"
            {...(md && {
              name: 'CheckRadioSolid',
              size: '$6',
              mr: '$0.5',
            })}
          />
        ) : (
          <Stack w={labelComponent && !md ? '$6' : '$8'} h={1} />
        )}
      </XStack>
    ),
    [
      description,
      disabled,
      handleSelect,
      label,
      labelComponent,
      paddingHorizontal,
      leading,
      md,
      selectedValue,
      testID,
      value,
    ],
  );
}

const useRenderPopoverTrigger = () => {
  const { md } = useMedia();
  return md ? null : (
    <Stack
      width="100%"
      height="100%"
      position="absolute"
      left={0}
      top={0}
      pointerEvents="none"
    />
  );
};

const sectionHeaderMdStyle = {
  size: '$headingSm' as const,
  py: '$2.5' as const,
};

const requestIdleCallback = (callback: () => void) => {
  setTimeout(callback, 150);
};

/**
 * Renders the dropdown content for the select component, displaying a list or sectioned list of selectable items within a popover.
 *
 * The content adapts to the presence of sections or a flat item list, and configures popover behavior and layout based on the number of items. Selection changes are deferred until after the dropdown closes.
 */
function SelectContent() {
  const {
    changeOpenStatus,
    value,
    isOpen,
    title,
    items,
    onValueChange,
    sections,
    sheetProps,
    floatingPanelProps,
    placement,
    labelInValue,
    waitForChangeBeforeClose,
    usingPercentSnapPoints: usingPercentSnapPointsFromContext,
    offset,
    searchable,
    fitSearchableSheet,
    searchPlaceholder,
  } = useContext(SelectContext);
  const isSelectingRef = useRef(false);
  const selectionGenerationRef = useRef(0);
  const handleSelect = useCallback(
    (item: ISelectItem) => {
      if (isSelectingRef.current) {
        return;
      }
      const nextValue = labelInValue ? item : item.value;
      if (waitForChangeBeforeClose) {
        const selectionGeneration = (selectionGenerationRef.current += 1);
        isSelectingRef.current = true;
        void (async () => {
          try {
            await onValueChange?.(nextValue);
          } finally {
            if (selectionGeneration === selectionGenerationRef.current) {
              isSelectingRef.current = false;
              changeOpenStatus?.(false);
            }
          }
        })();
        return;
      }
      changeOpenStatus?.(false);
      requestIdleCallback(() => {
        void onValueChange?.(nextValue);
      });
    },
    [changeOpenStatus, labelInValue, onValueChange, waitForChangeBeforeClose],
  );

  const handleOpenChange = useCallback(
    (openStatus: boolean) => {
      if (!openStatus) {
        // Closing the sheet cancels its pending selection lifecycle. The async
        // work itself may continue, but its stale finally block must not lock
        // or close a newly reopened Select instance.
        selectionGenerationRef.current += 1;
        isSelectingRef.current = false;
      }
      changeOpenStatus?.(openStatus);
    },
    [changeOpenStatus],
  );

  const renderItem = useCallback(
    ({ item }: { item: ISelectItem }) => (
      <SelectItem
        {...item}
        onSelect={handleSelect}
        selectedValue={(value as ISelectItem)?.value || (value as string)}
        testID={`select-item-${String(item.value)}`}
      />
    ),
    [handleSelect, value],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: ISelectSection }) => (
      <Heading
        size="$headingXs"
        $md={sectionHeaderMdStyle}
        py="$1.5"
        px="$2"
        color="$textSubdued"
      >
        {section.title}
      </Heading>
    ),
    [],
  );

  const keyExtractor = useCallback(
    (item: ISelectItem, index: number) =>
      `${String(item.value)}-${item.label}-${index}`,
    [],
  );

  const sectionSeparator = useMemo(() => <Stack h="$2" />, []);
  const popoverTrigger = useRenderPopoverTrigger();
  const isExpandedWindow = useOverlayWidthClass() === 'expanded';
  const isSearchSheet = isSelectSearchSheet({
    hasPopoverTrigger: Boolean(popoverTrigger),
    isExpandedWindow,
  });
  const [searchSheetContentHeight, setSearchSheetContentHeight] =
    useState<number>();
  const measureSearchSheet =
    !platformEnv.isNative && isSearchSheet && fitSearchableSheet;
  const renderContentVersion = waitForChangeBeforeClose
    ? `${String(isOpen)}-${String((value as ISelectItem)?.value ?? value)}`
    : isOpen;

  const renderContent = useMemo(
    () => {
      if (searchable && !sections) {
        if (!isOpen) {
          return null;
        }
        return (
          <SelectSearchableList
            items={items}
            renderItem={renderItem}
            extraData={value}
            searchPlaceholder={searchPlaceholder}
            isSheet={isSearchSheet}
            onSheetContentHeightChange={
              measureSearchSheet ? setSearchSheetContentHeight : undefined
            }
          />
        );
      }
      const listProps = {
        keyExtractor,
        estimatedItemSize: '$6',
        extraData: value,
        renderItem,
        p: '$1',
        $md: {
          p: '$3',
          // fix warning of `FlashList's rendered size is not usable`.
          // minHeight is 2 * $3 + $1(2px)
          minHeight: '$7',
        },
      };
      return sections ? (
        <SectionList
          sections={sections}
          renderSectionHeader={renderSectionHeader}
          SectionSeparatorComponent={sectionSeparator}
          {...(listProps as any)}
        />
      ) : (
        <ListView
          data={items}
          {...(listProps as Omit<IListViewProps<ISelectItem>, 'data'>)}
        />
      );
    },
    // Select lists are normally frozen while open. The wait mode is the one
    // exception: its selected check must follow the value that settles before
    // the sheet closes. isSearchSheet still updates so a resize that swaps the
    // open web panel and sheet does not keep the previous search layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [renderContentVersion, isSearchSheet, measureSearchSheet],
  );

  const usingPercentSnapPoints =
    usingPercentSnapPointsFromContext ||
    Boolean(searchable) ||
    Boolean(items?.length && items.length > 10);
  const mergedSheetProps = useMemo(
    () => ({
      dismissOnSnapToBottom: true,
      snapPointsMode: usingPercentSnapPoints
        ? ('percent' as const)
        : ('fit' as const),
      snapPoints: usingPercentSnapPoints ? [65] : undefined,
      ...sheetProps,
    }),
    [usingPercentSnapPoints, sheetProps],
  );
  const mergedFloatingPanelProps = useMemo(
    () => ({
      maxHeight: platformEnv.isNative ? undefined : '60vh',
      width: '$56',
      ...(searchable && !isSearchSheet
        ? {
            height: SELECT_SEARCHABLE_PANEL_HEIGHT,
            maxHeight: SELECT_SEARCHABLE_PANEL_HEIGHT,
          }
        : null),
      ...floatingPanelProps,
    }),
    [floatingPanelProps, isSearchSheet, searchable],
  );
  return (
    <Popover
      title={title || ''}
      open={isOpen}
      onOpenChange={handleOpenChange}
      keepChildrenMounted={platformEnv.isNative ? false : 'lazy'}
      mountNativePortalBeforeOpen
      sheetProps={mergedSheetProps}
      sheetContentHeight={
        measureSearchSheet ? searchSheetContentHeight : undefined
      }
      sheetContentScrollable={!searchable || Boolean(sections)}
      floatingPanelProps={mergedFloatingPanelProps}
      placement={placement}
      renderTrigger={popoverTrigger}
      renderContent={renderContent}
      offset={offset}
    />
  );
}

function SelectFrame<
  T extends string | number | boolean | undefined | ISelectItem,
>(props: ISelectProps<T>) {
  assertOverlayProps('Select', props);
  const {
    items,
    placeholder,
    value,
    open: openProp,
    onChange,
    onOpenChange,
    children,
    title,
    disabled,
    sections,
    sheetProps,
    offset,
    labelInValue = false,
    floatingPanelProps,
    placement = platformEnv.isNative ? 'bottom-start' : undefined,
    usingPercentSnapPoints,
    waitForChangeBeforeClose,
    searchable,
    fitSearchableSheet,
    searchPlaceholder,
  } = props;
  const [isOpenInternal, setIsOpenInternal] = useState(false);
  const isControlled = openProp !== undefined;
  const isOpen = isControlled ? openProp : isOpenInternal;
  const changeOpenStatus = useCallback(
    (openStatus: boolean) => {
      if (isControlled) {
        onOpenChange?.(openStatus);
      } else {
        setIsOpenInternal(openStatus);
        void timerUtils.setTimeoutPromised(() => {
          onOpenChange?.(openStatus);
        });
      }
    },
    [isControlled, onOpenChange],
  );
  // eslint-disable-next-line no-bitwise
  const context = useMemo(
    () => ({
      isOpen,
      changeOpenStatus,
      value,
      labelInValue,
      onValueChange: onChange,
      items,
      sections,
      title,
      placeholder,
      disabled,
      sheetProps,
      floatingPanelProps,
      placement,
      offset,
      usingPercentSnapPoints,
      waitForChangeBeforeClose,
      searchable,
      fitSearchableSheet,
      searchPlaceholder,
    }),
    [
      isOpen,
      labelInValue,
      changeOpenStatus,
      value,
      onChange,
      items,
      sections,
      title,
      placeholder,
      disabled,
      sheetProps,
      floatingPanelProps,
      placement,
      offset,
      usingPercentSnapPoints,
      waitForChangeBeforeClose,
      searchable,
      fitSearchableSheet,
      searchPlaceholder,
    ],
  );
  return (
    <SelectContext.Provider value={context as IContextType}>
      <Stack position="relative">{children}</Stack>
    </SelectContext.Provider>
  );
}

function BasicSelect<
  T extends string | number | boolean | undefined | ISelectItem,
>({
  renderTrigger,
  testID = '',
  defaultTriggerInputProps,
  ...props
}: ISelectProps<T>) {
  const media = useMedia();
  const defaultChevronTop = media.gtMd ? '$2' : '$3';
  const isSmallTrigger = defaultTriggerInputProps?.size === 'small';
  const defaultRenderTrigger = useCallback(
    ({
      label,
      labelComponent,
      placeholder,
      disabled,
    }: ISelectRenderTriggerProps) => (
      <Stack
        position="relative"
        flex={1}
        flexBasis={platformEnv.isNative ? undefined : 'auto'}
        // Android 16, RN 0.88.0 (2026-12-30): enabling a trigger during a
        // screen pop moved its input even with a stable settings row above it.
        // Retest on RN upgrades before removing this guard.
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
      >
        <Input
          value={labelComponent ? '' : label}
          accessibilityLabel={labelComponent ? label : undefined}
          disabled={disabled}
          placeholder={placeholder}
          readonly
          flex={1}
          testID={`${testID}-input`}
          {...defaultTriggerInputProps}
        />
        {labelComponent ? (
          <Stack
            position="absolute"
            left="$3"
            right="$8"
            top={0}
            bottom={0}
            justifyContent="center"
            pointerEvents="none"
          >
            {labelComponent}
          </Stack>
        ) : null}
        {/* <Icon
          name="ChevronBottomSolid"
          position="absolute"
          right="$3"
          top="$2"
        /> */}
        <Icon
          name="ChevronDownSmallOutline"
          color="$iconSubdued"
          size={isSmallTrigger ? '$4.5' : undefined}
          position="absolute"
          right="$3"
          top={isSmallTrigger ? 5 : defaultChevronTop}
        />
      </Stack>
    ),
    [defaultChevronTop, defaultTriggerInputProps, isSmallTrigger, testID],
  );
  return (
    <SelectFrame {...props}>
      <SelectTrigger renderTrigger={renderTrigger || defaultRenderTrigger} />
      <SelectContent />
    </SelectFrame>
  );
}

export { SELECT_SEARCHABLE_PANEL_HEIGHT };

export const Select = withStaticProperties(BasicSelect, {
  Frame: SelectFrame,
  Trigger: SelectTrigger,
  Content: SelectContent,
  Item: SelectItemView,
});

export * from './type';
