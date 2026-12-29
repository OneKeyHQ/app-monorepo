import type { ReactElement } from 'react';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { InputAccessoryView, Keyboard } from 'react-native';

import type {
  IDebugRenderTrackerProps,
  IElement,
  IInputProps,
  IInputRef,
  ISizableTextProps,
  IXStackProps,
} from '@onekeyhq/components';
import {
  Button,
  ButtonGroup,
  DebugRenderTracker,
  Dialog,
  Icon,
  IconButton,
  Input,
  ListView,
  ScrollView,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  Tooltip,
  XStack,
  YStack,
  useIsKeyboardShown,
  useMedia,
} from '@onekeyhq/components';
import { FixedColumnShadowOverlay } from '@onekeyhq/kit/src/components/FixedColumnShadowOverlay';
import {
  SHADOW_CONSTANTS,
  getWebClipPath,
  getWebShadowStyle,
  useFixedColumnShadow,
} from '@onekeyhq/kit/src/hooks/useFixedColumnShadow';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../../../utils/mobileLayoutTrace';
import { BatchedPerpRows } from '../../BatchedPerpRows';
import { TradingFormKeypad } from '../../TradingPanel/inputs/TradingFormKeypad';
import { TradingIntegerInput } from '../../TradingPanel/inputs/TradingIntegerInput';
import {
  TradingKeypadContext,
  createTradingKeypad,
} from '../../TradingPanel/inputs/tradingKeypad';
import { PerpDesktopEmptyState } from '../Components/PerpDesktopEmptyState';
import { calcCellAlign, getColumnStyle } from '../utils';
import {
  PERP_DESKTOP_EMPTY_STATE_TOP_INSET,
  PERP_DESKTOP_TABLE_ROW_HORIZONTAL_PADDING,
  PERP_DESKTOP_TABLE_ROW_PADDING_LEFT,
  PERP_DESKTOP_TABLE_ROW_PADDING_RIGHT,
  getPerpDesktopTableFixedSectionWidth,
} from '../utils/tableLayout';

import { PerpTableScrollView } from './PerpTableScrollView';

import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';

const TradesHistoryLoadingView = () => {
  return (
    <Stack
      flex={1}
      alignItems="flex-start"
      justifyContent="flex-start"
      p="$6"
      pt="$10"
      gap="$2"
    >
      <Skeleton h="$8" w="$40" />
      <Skeleton h="$6" w="$24" />
      <Skeleton h="$4" w="$16" />
    </Stack>
  );
};

const MobileCardSkeletonItem = () => (
  <YStack mt="$1.5" px="$4" py="$3" gap="$3">
    {/* Header: badge + name + leverage */}
    <XStack gap="$2" alignItems="center">
      <Skeleton w="$4" h="$4" borderRadius="$1" />
      <Skeleton w="$16" h="$3.5" />
      <Skeleton w="$10" h="$3" />
    </XStack>
    {/* PnL row */}
    <XStack justifyContent="space-between" alignItems="flex-start">
      <YStack gap="$1">
        <Skeleton w="$8" h="$2.5" />
        <Skeleton w="$16" h="$4" />
      </YStack>
      <YStack gap="$1" alignItems="flex-end">
        <Skeleton w="$6" h="$2.5" />
        <Skeleton w="$12" h="$4" />
      </YStack>
    </XStack>
    {/* Metrics row 1 */}
    <XStack justifyContent="space-between">
      <YStack gap="$1" flex={1}>
        <Skeleton w="$10" h="$2.5" />
        <Skeleton w="$14" h="$3" />
      </YStack>
      <YStack gap="$1" flex={1}>
        <Skeleton w="$8" h="$2.5" />
        <Skeleton w="$12" h="$3" />
      </YStack>
      <YStack gap="$1" flex={1} alignItems="flex-end">
        <Skeleton w="$10" h="$2.5" />
        <Skeleton w="$14" h="$3" />
      </YStack>
    </XStack>
    {/* Metrics row 2 */}
    <XStack justifyContent="space-between">
      <YStack gap="$1" flex={1}>
        <Skeleton w="$10" h="$2.5" />
        <Skeleton w="$14" h="$3" />
      </YStack>
      <YStack gap="$1" flex={1}>
        <Skeleton w="$8" h="$2.5" />
        <Skeleton w="$12" h="$3" />
      </YStack>
      <YStack gap="$1" flex={1} alignItems="flex-end">
        <Skeleton w="$10" h="$2.5" />
        <Skeleton w="$14" h="$3" />
      </YStack>
    </XStack>
    {/* Action buttons */}
    <XStack gap="$2.5">
      <Skeleton h="$9" flex={1} borderRadius="$full" />
      <Skeleton h="$9" flex={1} borderRadius="$full" />
    </XStack>
  </YStack>
);

const MobileCardLoadingSkeleton = () => (
  <YStack px="$1" pt="$1">
    <MobileCardSkeletonItem />
  </YStack>
);

const PaginationDoneOnKeyboard = ({
  inputAmount,
  totalAmount,
  onDone,
}: {
  inputAmount?: string;
  totalAmount?: string;
  onDone: () => void;
}) => {
  const intl = useIntl();
  const isShow = useIsKeyboardShown();
  let viewShow = platformEnv.isNativeIOS;
  if (!platformEnv.isNativeIOS) {
    viewShow = isShow;
  }
  return viewShow ? (
    <XStack
      p="$2.5"
      px="$3.5"
      justifyContent="space-between"
      bg="$bgSubdued"
      borderTopWidth="$px"
      borderTopColor="$borderSubduedLight"
    >
      <XStack>
        {totalAmount ? (
          <>
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_page })}{' '}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {inputAmount ?? ''}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {' '}
              / {totalAmount}
            </SizableText>
          </>
        ) : null}
        {inputAmount && !totalAmount ? (
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            {inputAmount}
          </SizableText>
        ) : null}
      </XStack>
      <Button
        testID="perp-btn"
        variant="tertiary"
        childrenAsText={false}
        onPress={() => {
          Keyboard.dismiss();
          onDone();
        }}
      >
        <SizableText size="$bodyMdMedium" color="$text">
          {intl.formatMessage({ id: ETranslations.global_done })}
        </SizableText>
      </Button>
    </XStack>
  ) : null;
};

const PageInput = platformEnv.isNative ? TradingIntegerInput : Input;

type IInputWithAccessoryDoneViewProps = IInputProps & {
  xStackProps?: IXStackProps;
  totalPages?: number;
  onDone: () => void;
};
export const InputWithAccessoryDoneView = ({
  xStackProps,
  totalPages,
  onDone,
  ...props
}: IInputWithAccessoryDoneViewProps) => {
  const accessoryViewId = useId();
  return (
    <XStack {...(xStackProps ?? {})}>
      <Input
        testID="perp-input-with-accessory-done-view-input"
        {...props}
        inputAccessoryViewID={accessoryViewId}
        onBlur={(e) => {
          if (props.onBlur) {
            props.onBlur(e);
          }
        }}
        onFocus={(e) => {
          if (props.onFocus) {
            props.onFocus(e);
          }
        }}
      />
      {platformEnv.isNativeIOS ? (
        <InputAccessoryView nativeID={accessoryViewId}>
          <PaginationDoneOnKeyboard
            inputAmount={props.value}
            totalAmount={totalPages?.toString()}
            onDone={onDone}
          />
        </InputAccessoryView>
      ) : null}
    </XStack>
  );
};

const PaginationFooter = ({
  currentPage,
  totalPages,
  onPreviousPage,
  isMobile,
  onNextPage,
  onPageChange,
  headerBgColor,
  headerTextColor,
  borderColor,
  onViewAll,
  paginationAction,
}: {
  currentPage: number;
  totalPages: number;
  onPreviousPage: () => void;
  onNextPage: () => void;
  onPageChange: (page: number) => void;
  headerBgColor: string;
  headerTextColor: string;
  borderColor: string;
  isMobile?: boolean;
  onViewAll?: () => void;
  paginationAction?: ReactElement | null;
}) => {
  const intl = useIntl();
  const { md } = useMedia();
  const usePageDialog = isMobile || platformEnv.isNative;
  const shouldFocusAfterSheetOpen = platformEnv.isNative && md;
  const [inputValue, setInputValue] = useState(currentPage.toString());

  useEffect(() => {
    setInputValue(currentPage.toString());
  }, [currentPage]);

  const handleInputChange = (value: string) => {
    setInputValue(value);
  };

  const handleInputSubmit = () => {
    const page = parseInt(inputValue, 10);
    if (page >= 1 && page <= totalPages) {
      onPageChange(page);
    } else {
      setInputValue(currentPage.toString());
    }
  };

  const handleInputBlur = () => {
    handleInputSubmit();
  };

  const handleMobilePagePress = () => {
    const keypad = platformEnv.isNative
      ? createTradingKeypad({ current: null })
      : undefined;
    let pageInput: IInputRef | null = null;
    let isSheetOpen = false;
    let isClosing = false;
    let hasFocusedPageInput = false;
    let hasPositionedPageInput = false;
    const focusPageInputWhenReady = () => {
      if (!isSheetOpen || !pageInput || isClosing || hasFocusedPageInput) {
        return;
      }
      // The lazy field and sheet animation can become ready in either order.
      hasFocusedPageInput = true;
      pageInput.focus();
    };
    Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.global_bulk_accounts_page_number,
      }),
      // Let the input own initial focus; the web focus scope can also select text.
      onOpenAutoFocus: (event) => event.preventDefault(),
      onCloseRequested: () => {
        isClosing = true;
      },
      sheetProps: shouldFocusAfterSheetOpen
        ? {
            onAnimationComplete: ({ open }) => {
              isSheetOpen = open;
              focusPageInputWhenReady();
            },
          }
        : undefined,
      renderContent: (
        <TradingKeypadContext.Provider value={keypad}>
          <Dialog.Form
            formProps={{ defaultValues: { page: String(currentPage) } }}
          >
            <Dialog.FormField
              name="page"
              rules={{
                validate: (value: string) => {
                  const page = Number(value);
                  return (
                    (Number.isInteger(page) &&
                      page >= 1 &&
                      page <= totalPages) ||
                    intl.formatMessage({
                      id: ETranslations.global_bulk_accounts_page_number_error,
                    })
                  );
                },
              }}
            >
              <PageInput
                ref={(instance) => {
                  pageInput = instance;
                  focusPageInputWhenReady();
                }}
                testID="perp-pagination-page-input"
                autoFocus={!shouldFocusAfterSheetOpen}
                autoScrollToTop={false}
                onFocus={() => {
                  if (!platformEnv.isNativeAndroid || hasPositionedPageInput) {
                    return;
                  }
                  hasPositionedPageInput = true;
                  // Wait for the initial value to reach the native input.
                  requestAnimationFrame(() => {
                    if (!isClosing) {
                      const end = String(currentPage).length;
                      pageInput?.setSelection?.(end, end);
                    }
                  });
                }}
                keyboardType="number-pad"
                size="large"
                maxLength={totalPages.toString().length}
                placeholder={`1–${totalPages}`}
              />
            </Dialog.FormField>
          </Dialog.Form>
          <Dialog.Footer
            onConfirm={async ({ getForm, close }) => {
              const values = getForm()?.getValues() as
                | { page: string }
                | undefined;
              if (values) {
                onPageChange(Number(values.page));
                await close();
              }
            }}
            extraContent={
              keypad ? <TradingFormKeypad keypad={keypad} inline /> : null
            }
          />
        </TradingKeypadContext.Provider>
      ),
    });
  };

  if (totalPages <= 1 && !onViewAll && !paginationAction) {
    return null;
  }

  return (
    <XStack
      py="$3"
      px="$4"
      gap="$4"
      justifyContent={isMobile ? 'center' : 'flex-start'}
      alignItems="center"
      bg={headerBgColor}
      borderTopWidth="$px"
      borderTopColor={borderColor}
    >
      {totalPages > 1 && usePageDialog ? (
        <Stack borderRadius="$2" overflow="hidden">
          <ButtonGroup>
            <ButtonGroup.Item
              testID="perp-pagination-prev"
              opacity={1}
              maxWidth={42}
              disabled={currentPage === 1}
              onPress={onPreviousPage}
            >
              <Icon
                name="ChevronLeftSmallOutline"
                size="$5"
                ml="$1"
                opacity={currentPage === 1 ? 0.5 : undefined}
              />
            </ButtonGroup.Item>
            <ButtonGroup.Item
              testID="perp-pagination-page-number"
              px="$3"
              onPress={handleMobilePagePress}
            >
              <SizableText size="$bodyLgMedium">
                {currentPage} / {totalPages}
              </SizableText>
            </ButtonGroup.Item>
            <ButtonGroup.Item
              testID="perp-pagination-next"
              opacity={1}
              maxWidth={42}
              disabled={currentPage === totalPages}
              onPress={onNextPage}
            >
              <Icon
                name="ChevronRightSmallOutline"
                size="$5"
                mr="$1"
                opacity={currentPage === totalPages ? 0.5 : undefined}
              />
            </ButtonGroup.Item>
          </ButtonGroup>
        </Stack>
      ) : null}
      {totalPages > 1 && !usePageDialog ? (
        <>
          <IconButton
            testID="perp-handle-input-blur-icon-btn"
            borderRadius="$full"
            borderWidth="$px"
            borderColor="$border"
            variant="tertiary"
            size="small"
            disabled={currentPage === 1}
            onPress={onPreviousPage}
            icon="ChevronLeftOutline"
          />
          <XStack gap="$2" alignItems="center">
            <InputWithAccessoryDoneView
              value={inputValue}
              onChangeText={handleInputChange}
              selection={
                platformEnv.isNative
                  ? { start: inputValue.length, end: inputValue.length }
                  : undefined
              }
              onSubmitEditing={handleInputSubmit}
              onBlur={handleInputBlur}
              keyboardType="numeric"
              w={isMobile ? '100%' : '$12'}
              containerProps={isMobile ? { w: 40 } : undefined}
              h="$7"
              p="$1"
              textAlign="center"
              borderColor="$borderStrong"
              borderRadius="$2"
              maxLength={totalPages.toString().length}
              onDone={handleInputSubmit}
              xStackProps={{
                w: isMobile ? 40 : undefined,
              }}
              totalPages={totalPages}
            />
            <SizableText size="$bodyMd" color={headerTextColor}>
              /
            </SizableText>
            <SizableText size="$bodyMd" color={headerTextColor}>
              {totalPages}
            </SizableText>
          </XStack>
          <IconButton
            testID="perp-icon-btn"
            borderRadius="$full"
            borderWidth="$px"
            borderColor="$border"
            variant="tertiary"
            size="small"
            disabled={currentPage === totalPages}
            onPress={onNextPage}
            icon="ChevronRightOutline"
          />
        </>
      ) : null}
      {onViewAll ? (
        <Button
          testID="perp-btn"
          variant="tertiary"
          size="small"
          ml={!isMobile && totalPages > 1 ? '$1.5' : undefined}
          onPress={() => {
            onViewAll();
          }}
        >
          {intl.formatMessage({ id: ETranslations.global_view_more })}
        </Button>
      ) : null}
      {paginationAction}
    </XStack>
  );
};

export interface IColumnConfig {
  tooltip?: string;
  key: string;
  title: string;
  width?: number; // Fixed width
  minWidth?: number;
  flex?: number;
  align?: 'left' | 'center' | 'right';
  headerRightPadding?: number;
  headerHoverStyle?: ISizableTextProps['hoverStyle'];
  onPress?: () => void;
  fixed?: boolean;
}

export type IRenderMode = 'full' | 'left' | 'right';

export interface ICommonTableListViewProps<T = unknown> {
  columns: IColumnConfig[];
  data: T[];
  renderRow: (
    item: T,
    index: number,
    renderMode?: IRenderMode,
    isHovered?: boolean,
    onHoverChange?: (index: number | null) => void,
  ) => ReactElement;
  keyExtractor?: (item: T, index: number) => string;
  emptyMessage?: string;
  emptySubMessage?: string;
  ListEmptyComponent?: ReactElement | null;
  desktopEmptyStateTopInset?: number;
  minTableWidth?: number;
  singleLineHeaders?: boolean;
  headerBgColor?: string;
  headerTextColor?: string;
  borderColor?: string;
  rowHoverColor?: string;
  isMobile?: boolean;
  // pagination
  enablePagination?: boolean;
  pageSize?: number;
  currentListPage?: number;
  setCurrentListPage?: (page: number) => void;
  disableListScroll?: boolean;
  inlineBatch?: { key: string | null | undefined; rowHeight: number };
  listLoading?: boolean;
  paginationToBottom?: boolean;
  listViewDebugRenderTrackerProps?: IDebugRenderTrackerProps;
  onViewAll?: () => void;
  paginationAction?: ReactElement | null;
  ListHeaderComponent?: ReactElement | null;
  mobileLoadingComponent?: ReactElement;
}

export function CommonTableListView<T>({
  columns,
  data,
  disableListScroll,
  inlineBatch,
  renderRow,
  keyExtractor,
  currentListPage,
  listLoading,
  setCurrentListPage,
  paginationToBottom,
  isMobile,
  emptyMessage = 'No data',
  emptySubMessage = 'Data will appear here',
  ListEmptyComponent,
  desktopEmptyStateTopInset = 0,
  minTableWidth: _minTableWidth,
  singleLineHeaders,
  headerBgColor = '$bgApp',
  headerTextColor = '$textSubdued',
  borderColor = '$borderSubdued',
  enablePagination = true,
  pageSize = 20,
  listViewDebugRenderTrackerProps,
  onViewAll,
  paginationAction,
  ListHeaderComponent,
  mobileLoadingComponent,
}: ICommonTableListViewProps<T>) {
  const themeVariant = useThemeVariant();
  const isDark = themeVariant === 'dark';

  const scrollableColumns = useMemo(
    () => columns.filter((c) => !c.fixed),
    [columns],
  );
  const fixedColumns = useMemo(() => columns.filter((c) => c.fixed), [columns]);
  const hasFixedColumns = fixedColumns.length > 0;

  const scrollableMinWidth = useMemo(
    () =>
      scrollableColumns.reduce(
        (sum, col) => sum + (col.width || col.minWidth || 0),
        PERP_DESKTOP_TABLE_ROW_HORIZONTAL_PADDING,
      ),
    [scrollableColumns],
  );
  const fixedMinWidth = useMemo(
    () =>
      fixedColumns.reduce(
        (sum, col) => sum + (col.width || col.minWidth || 0),
        0,
      ),
    [fixedColumns],
  );
  const fixedSectionWidth = useMemo(
    () => getPerpDesktopTableFixedSectionWidth(fixedMinWidth),
    [fixedMinWidth],
  );

  const [hoveredRowIndex, setHoveredRowIndex] = useState<number | null>(null);
  const desktopScrollableRowsRef = useRef<IElement | null>(null);
  const desktopFixedRowsRef = useRef<IElement | null>(null);

  const paginatedData = useMemo<T[]>(() => {
    if (!enablePagination || data.length <= pageSize || !currentListPage) {
      return data;
    }
    const startIndex = (currentListPage - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    return data.slice(startIndex, endIndex);
  }, [data, currentListPage, pageSize, enablePagination]);

  const effectiveListLoading = Boolean(
    listLoading && paginatedData.length === 0,
  );
  const showDesktopEmptyState =
    !effectiveListLoading && paginatedData.length === 0;

  // Fixed column shadow management using shared hook
  // Right-fixed column: shadow shows when scrollable content is not scrolled to end
  const {
    showShadow: showFixedShadow,
    scrollViewRef,
    handleNativeScroll,
    handleWebScroll,
    shadowTransitionEnabled,
  } = useFixedColumnShadow({
    position: 'right',
    enabled: hasFixedColumns && !isMobile && !showDesktopEmptyState,
    initialVisible: true,
  });

  const headerScrollViewRef = useRef<React.ElementRef<
    typeof ScrollView
  > | null>(null);
  const [desktopContentWidth, setDesktopContentWidth] = useState<number>();
  const handleDesktopContentSizeChange = useCallback((width: number) => {
    setDesktopContentWidth(width > 0 ? width : undefined);
  }, []);

  // Fixed-column rows live in a separate stack, so mirror each scrollable
  // row's height onto them. ResizeObserver writes land before paint, while
  // async onLayout left fixed rows misaligned (and collapsed after a hidden
  // tab measured 0) for several frames on tab switch.
  useLayoutEffect(() => {
    if (
      platformEnv.isNative ||
      isMobile ||
      !hasFixedColumns ||
      paginatedData.length === 0
    ) {
      return;
    }
    const scrollableRows: unknown = desktopScrollableRowsRef.current;
    const fixedRows: unknown = desktopFixedRowsRef.current;
    if (
      !(scrollableRows instanceof HTMLElement) ||
      !(fixedRows instanceof HTMLElement)
    ) {
      return;
    }
    const syncRowHeights = () => {
      const count = Math.min(
        scrollableRows.children.length,
        fixedRows.children.length,
      );
      for (let index = 0; index < count; index += 1) {
        const { height } =
          scrollableRows.children[index].getBoundingClientRect();
        const fixedRow = fixedRows.children[index];
        // Hidden tabs measure 0; keep the last height until shown again.
        if (height > 0 && fixedRow instanceof HTMLElement) {
          fixedRow.style.height = `${height}px`;
        }
      }
    };
    syncRowHeights();
    const observer = new ResizeObserver(syncRowHeights);
    Array.from(scrollableRows.children).forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [hasFixedColumns, isMobile, paginatedData]);

  // Native desktop layouts retain separate header and body scroll views.
  const handleDesktopBodyScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      headerScrollViewRef.current?.scrollTo({
        x: event.nativeEvent.contentOffset.x,
        animated: false,
      });
      handleNativeScroll(event);
    },
    [handleNativeScroll],
  );

  const totalPages = useMemo(() => {
    if (!enablePagination || data.length <= pageSize) return 1;
    return Math.ceil(data.length / pageSize);
  }, [data.length, pageSize, enablePagination]);

  const handlePreviousPage = () => {
    if (currentListPage && currentListPage > 1 && setCurrentListPage) {
      setCurrentListPage(currentListPage - 1);
    }
  };

  const handleNextPage = () => {
    if (currentListPage && currentListPage < totalPages && setCurrentListPage) {
      setCurrentListPage(currentListPage + 1);
    }
  };

  const handlePageChange = (page: number) => {
    if (setCurrentListPage) {
      setCurrentListPage(page);
    }
  };
  const defaultEmptyComponent = (
    <YStack flex={1} alignItems="center" p="$6">
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        {emptyMessage}
      </SizableText>
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        textAlign="center"
        mt="$2"
      >
        {emptySubMessage}
      </SizableText>
    </YStack>
  );
  const emptyComponent = ListEmptyComponent ?? defaultEmptyComponent;
  const desktopEmptyComponent = ListEmptyComponent ? (
    emptyComponent
  ) : (
    <PerpDesktopEmptyState title={emptyMessage} alignToTop />
  );
  useEffect(() => {
    if (!isMobile && showDesktopEmptyState) {
      headerScrollViewRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [isMobile, showDesktopEmptyState]);
  const mobileLayoutRectsRef = useRef<
    Record<string, IPerpsMobileLayoutTraceRect | undefined>
  >({});
  const mobileContentHeightRef = useRef<number | undefined>(undefined);
  const traceName =
    listViewDebugRenderTrackerProps?.name ?? 'CommonTableListView';

  const handleMobileTraceLayout = useCallback(
    (name: string, event: LayoutChangeEvent) => {
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (
        isPerpsMobileLayoutTraceRectChanged(
          mobileLayoutRectsRef.current[name],
          rect,
        )
      ) {
        tracePerpsMobileLayout(`tableList.${name}.layout`, {
          traceName,
          rect,
          dataLength: data.length,
          paginatedLength: paginatedData.length,
          listLoading: effectiveListLoading,
          disableListScroll,
          hasHeader: Boolean(ListHeaderComponent),
          hasEmptyComponent: Boolean(ListEmptyComponent),
          enablePagination,
          totalPages,
        });
        mobileLayoutRectsRef.current[name] = rect;
      }
    },
    [
      ListEmptyComponent,
      ListHeaderComponent,
      data.length,
      disableListScroll,
      enablePagination,
      effectiveListLoading,
      paginatedData.length,
      totalPages,
      traceName,
    ],
  );

  const handleMobileContentSizeChange = useCallback(
    (_width: number, height: number) => {
      const roundedHeight = Math.round(height * 100) / 100;
      const prevHeight = mobileContentHeightRef.current;
      if (
        prevHeight === undefined ||
        Math.abs(prevHeight - roundedHeight) > 0.5
      ) {
        tracePerpsMobileLayout('tableList.contentSize.height', {
          traceName,
          height: roundedHeight,
          prevHeight,
          delta:
            prevHeight === undefined ? undefined : roundedHeight - prevHeight,
          dataLength: data.length,
          paginatedLength: paginatedData.length,
          listLoading: effectiveListLoading,
          disableListScroll,
          hasHeader: Boolean(ListHeaderComponent),
          hasEmptyComponent: Boolean(ListEmptyComponent),
        });
        mobileContentHeightRef.current = roundedHeight;
      }
    },
    [
      ListEmptyComponent,
      ListHeaderComponent,
      data.length,
      disableListScroll,
      effectiveListLoading,
      paginatedData.length,
      traceName,
    ],
  );

  useEffect(() => {
    if (!isMobile) {
      return;
    }
    tracePerpsMobileLayout('tableList.state', {
      traceName,
      dataLength: data.length,
      paginatedLength: paginatedData.length,
      listLoading: effectiveListLoading,
      disableListScroll,
      hasHeader: Boolean(ListHeaderComponent),
      hasEmptyComponent: Boolean(ListEmptyComponent),
      enablePagination,
      totalPages,
      currentListPage,
      paginationToBottom,
      onViewAll: Boolean(onViewAll),
    });
  }, [
    ListEmptyComponent,
    ListHeaderComponent,
    currentListPage,
    data.length,
    disableListScroll,
    enablePagination,
    isMobile,
    effectiveListLoading,
    onViewAll,
    paginatedData.length,
    paginationToBottom,
    totalPages,
    traceName,
  ]);

  if (isMobile) {
    const paginationFooter =
      enablePagination &&
      currentListPage &&
      totalPages > 1 &&
      !paginationToBottom ? (
        <PaginationFooter
          isMobile={isMobile}
          currentPage={currentListPage ?? 1}
          totalPages={totalPages}
          onPreviousPage={handlePreviousPage}
          onNextPage={handleNextPage}
          onPageChange={handlePageChange}
          headerBgColor={headerBgColor}
          headerTextColor={headerTextColor}
          borderColor={borderColor}
        />
      ) : null;

    // OK-56055: a FlashList with scrollEnabled=false nested inside the outer page
    // ScrollView (PerpMobileLayout) cannot extend its virtualization window via
    // the parent scroll, so on iOS it intermittently renders only the first rows
    // with a large blank gap and becomes unscrollable until a re-measure (e.g. a
    // tab switch). Render embedded rows inline so the parent owns scrolling.
    // Lists that own their scroll (e.g. trades history) keep FlashList.
    const renderRowsInline = Boolean(disableListScroll);
    const listBottomPadding =
      paginatedData.length === 0 || (enablePagination && totalPages > 1)
        ? 0
        : 16;

    let ListContent: ReactElement;
    if (renderRowsInline) {
      let inlineRows: ReactElement | ReactElement[];
      if (paginatedData.length === 0) {
        inlineRows = effectiveListLoading
          ? (mobileLoadingComponent ?? <MobileCardLoadingSkeleton />)
          : emptyComponent;
      } else {
        const rows = paginatedData.map((item, index) => (
          <Fragment key={keyExtractor?.(item, index) ?? String(index)}>
            {renderRow(item, index, 'full')}
          </Fragment>
        ));
        inlineRows =
          platformEnv.isNative && inlineBatch ? (
            <BatchedPerpRows
              key={inlineBatch.key}
              placeholderHeight={inlineBatch.rowHeight}
            >
              {rows}
            </BatchedPerpRows>
          ) : (
            rows
          );
      }
      ListContent = (
        <DebugRenderTracker {...listViewDebugRenderTrackerProps}>
          <YStack
            onLayout={(event) => handleMobileTraceLayout('list', event)}
            flexGrow={paginatedData.length === 0 ? 1 : undefined}
            paddingBottom={listBottomPadding}
          >
            {ListHeaderComponent}
            {inlineRows}
            {paginationFooter}
          </YStack>
        </DebugRenderTracker>
      );
    } else {
      ListContent = (
        <DebugRenderTracker {...listViewDebugRenderTrackerProps}>
          <ListView
            onLayout={(event) => handleMobileTraceLayout('list', event)}
            onContentSizeChange={handleMobileContentSizeChange}
            showsVerticalScrollIndicator={false}
            scrollEnabled={!disableListScroll}
            data={paginatedData}
            keyExtractor={keyExtractor}
            ListHeaderComponent={ListHeaderComponent ?? undefined}
            ListFooterComponent={paginationFooter ?? undefined}
            renderItem={({ item, index }) => {
              return renderRow(item, index, 'full');
            }}
            ListEmptyComponent={
              effectiveListLoading
                ? (mobileLoadingComponent ?? <TradesHistoryLoadingView />)
                : emptyComponent
            }
            contentContainerStyle={{
              flexGrow: paginatedData.length === 0 ? 1 : undefined,
              paddingBottom: listBottomPadding,
            }}
          />
        </DebugRenderTracker>
      );
    }

    const MobileListContent = (
      <Stack
        flex={1}
        position="relative"
        onLayout={(event) => handleMobileTraceLayout('listContainer', event)}
      >
        {ListContent}
      </Stack>
    );

    if (
      (paginationToBottom && currentListPage && totalPages > 1) ||
      onViewAll
    ) {
      return (
        <YStack
          flex={1}
          onLayout={(event) =>
            handleMobileTraceLayout('withPaginationRoot', event)
          }
        >
          {MobileListContent}
          <PaginationFooter
            isMobile={isMobile}
            currentPage={currentListPage ?? 1}
            totalPages={totalPages}
            onPreviousPage={handlePreviousPage}
            onNextPage={handleNextPage}
            onViewAll={onViewAll}
            onPageChange={handlePageChange}
            headerBgColor={headerBgColor}
            headerTextColor={headerTextColor}
            borderColor={borderColor}
          />
        </YStack>
      );
    }
    return MobileListContent;
  }

  const renderHeaderCell = (column: IColumnConfig, _index: number) => (
    <XStack
      key={column.key}
      {...getColumnStyle(column)}
      justifyContent={calcCellAlign(column.align) as any}
      onPress={column.onPress}
      cursor={column.onPress ? 'pointer' : 'default'}
    >
      {column.tooltip ? (
        <Tooltip
          placement="top"
          renderTrigger={
            <SizableText
              size="$bodySmMedium"
              numberOfLines={singleLineHeaders ? 1 : undefined}
              mr={column.headerRightPadding}
              hoverStyle={column.headerHoverStyle}
              borderBottomWidth="$px"
              borderTopWidth={0}
              borderLeftWidth={0}
              borderRightWidth={0}
              borderBottomColor="$border"
              borderStyle="dashed"
              cursor="help"
              color={column.onPress ? '$bgAccent' : headerTextColor}
              textAlign={column.align || 'left'}
            >
              {column.title}
            </SizableText>
          }
          renderContent={column.tooltip}
        />
      ) : (
        <SizableText
          size="$bodySmMedium"
          numberOfLines={singleLineHeaders ? 1 : undefined}
          mr={column.headerRightPadding}
          hoverStyle={column.headerHoverStyle}
          borderBottomWidth="$px"
          borderBottomColor="transparent"
          cursor={column.onPress ? 'pointer' : 'default'}
          color={column.onPress ? '$bgAccent' : headerTextColor}
          textAlign={column.align || 'left'}
        >
          {column.title}
        </SizableText>
      )}
    </XStack>
  );
  const desktopScrollableHeader = (
    <XStack
      testID="perp-desktop-table-header-content"
      flex={1}
      py="$2"
      pl={PERP_DESKTOP_TABLE_ROW_PADDING_LEFT}
      pr={PERP_DESKTOP_TABLE_ROW_PADDING_RIGHT}
      minWidth={scrollableMinWidth}
    >
      {scrollableColumns.map((column, index) =>
        renderHeaderCell(column, index),
      )}
    </XStack>
  );
  const desktopFixedHeader = hasFixedColumns ? (
    <XStack
      position={platformEnv.isNative ? undefined : 'sticky'}
      $platform-web={{ right: 0, zIndex: 1 }}
      bg={headerBgColor}
      py="$2"
      pl={PERP_DESKTOP_TABLE_ROW_PADDING_LEFT}
      pr={PERP_DESKTOP_TABLE_ROW_PADDING_RIGHT}
      width={fixedSectionWidth}
      minWidth={fixedSectionWidth}
      flexShrink={0}
    >
      {fixedColumns.map((column, index) => renderHeaderCell(column, index))}
    </XStack>
  ) : null;
  const desktopHeader = (
    <XStack
      width={desktopContentWidth}
      borderBottomWidth="$px"
      borderBottomColor={borderColor}
      bg={headerBgColor}
    >
      {/* Content sizing must mirror the body scroller below, otherwise the
          header stops at scrollableMinWidth while the body stretches and the
          columns drift apart. A zero flex basis prevents long cell text from
          widening either scroller beyond the configured columns. */}
      <ScrollView
        ref={headerScrollViewRef}
        testID="perp-desktop-table-header"
        style={{ flex: 1 }}
        horizontal
        scrollEnabled={!platformEnv.isNative && showDesktopEmptyState}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          minWidth: scrollableMinWidth,
          flexGrow: 1,
          flexBasis: 0,
        }}
      >
        {desktopScrollableHeader}
      </ScrollView>
      {desktopFixedHeader}
    </XStack>
  );
  const desktopScrollableContent = (
    <YStack flex={1} minWidth={scrollableMinWidth} cursor="default">
      <YStack
        ref={desktopScrollableRowsRef}
        flex={!platformEnv.isNative ? undefined : 1}
        flexShrink={!platformEnv.isNative ? 0 : undefined}
        pb={enablePagination ? 0 : '$4'}
      >
        {effectiveListLoading ? (
          <YStack flex={1} justifyContent="center" alignItems="center" p="$20">
            <Spinner size="large" />
          </YStack>
        ) : null}
        {!effectiveListLoading && paginatedData.length > 0
          ? paginatedData.map((item, index) => {
              const key = keyExtractor?.(item, index) ?? String(index);
              const row = renderRow(
                item,
                index,
                hasFixedColumns ? 'left' : 'full',
                hoveredRowIndex === index,
                setHoveredRowIndex,
              );
              return !platformEnv.isNative && hasFixedColumns ? (
                <YStack key={key} flexShrink={0}>
                  {row}
                </YStack>
              ) : (
                <Fragment key={key}>{row}</Fragment>
              );
            })
          : null}
      </YStack>
    </YStack>
  );
  const desktopFixedContent = hasFixedColumns ? (
    <YStack
      position={platformEnv.isNative ? undefined : 'sticky'}
      width={fixedSectionWidth}
      minWidth={fixedSectionWidth}
      flexShrink={0}
      cursor="default"
      bg="$bgApp"
      $platform-web={{
        right: 0,
        zIndex: 1,
        boxShadow: showFixedShadow
          ? getWebShadowStyle('right', isDark)
          : 'none',
        clipPath: getWebClipPath('right'),
        transition: shadowTransitionEnabled
          ? `box-shadow ${SHADOW_CONSTANTS.TRANSITION_DURATION} ease-in-out`
          : 'none',
      }}
    >
      <FixedColumnShadowOverlay
        position="right"
        visible={showFixedShadow}
        isDark={isDark}
      />
      <YStack
        ref={desktopFixedRowsRef}
        flex={!platformEnv.isNative ? undefined : 1}
        flexShrink={!platformEnv.isNative ? 0 : undefined}
        pb={enablePagination ? 0 : '$4'}
      >
        {effectiveListLoading ? <YStack flex={1} p="$20" /> : null}
        {!effectiveListLoading && paginatedData.length === 0 ? (
          <YStack flex={1} p="$5" />
        ) : null}
        {!effectiveListLoading && paginatedData.length > 0
          ? paginatedData.map((item, index) => {
              const key = keyExtractor?.(item, index) ?? String(index);
              const row = renderRow(
                item,
                index,
                'right',
                hoveredRowIndex === index,
                setHoveredRowIndex,
              );
              return !platformEnv.isNative ? (
                <YStack key={key} flexShrink={0}>
                  {row}
                </YStack>
              ) : (
                <Fragment key={key}>{row}</Fragment>
              );
            })
          : null}
      </YStack>
    </YStack>
  ) : null;
  const desktopTable = (
    <XStack flex={1}>
      <PerpTableScrollView
        ref={scrollViewRef}
        testID="perp-desktop-table-body"
        style={{
          flex: 1,
        }}
        horizontal
        showsHorizontalScrollIndicator
        nestedScrollEnabled
        onScroll={handleDesktopBodyScroll}
        scrollEventThrottle={1}
        contentContainerStyle={{
          minWidth: scrollableMinWidth,
          flexGrow: 1,
          flexBasis: 0,
        }}
      >
        {desktopScrollableContent}
      </PerpTableScrollView>

      {/* Fixed columns */}
      {desktopFixedContent}
    </XStack>
  );

  const desktopPaginationFooter =
    enablePagination && currentListPage ? (
      <PaginationFooter
        currentPage={currentListPage}
        totalPages={totalPages}
        onPreviousPage={handlePreviousPage}
        onNextPage={handleNextPage}
        onPageChange={handlePageChange}
        isMobile={isMobile}
        headerBgColor={headerBgColor}
        headerTextColor={headerTextColor}
        borderColor={borderColor}
        onViewAll={onViewAll}
        paginationAction={paginationAction}
      />
    ) : null;

  if (!platformEnv.isNative && !showDesktopEmptyState) {
    return (
      <YStack flex={1} minHeight={0} testID="perp-desktop-table">
        {/* A single viewport lets the browser move headers and rows together,
            including compositor-driven scrolling while JavaScript is busy. */}
        <ScrollView
          ref={scrollViewRef}
          testID="perp-desktop-table-scroll"
          flex={1}
          overflowX="auto"
          overflowY="auto"
          showsHorizontalScrollIndicator
          showsVerticalScrollIndicator
          onScroll={handleWebScroll}
          scrollEventThrottle={1}
          contentContainerStyle={{
            flexGrow: 1,
            minWidth:
              scrollableMinWidth + (hasFixedColumns ? fixedSectionWidth : 0),
          }}
        >
          <XStack
            testID="perp-desktop-table-header"
            position="sticky"
            top={0}
            zIndex={2}
            flexShrink={0}
            borderBottomWidth="$px"
            borderBottomColor={borderColor}
            bg={headerBgColor}
          >
            {desktopScrollableHeader}
            {desktopFixedHeader}
          </XStack>
          <XStack testID="perp-desktop-table-body" flex={1}>
            {desktopScrollableContent}
            {desktopFixedContent}
          </XStack>
        </ScrollView>
        {desktopPaginationFooter}
      </YStack>
    );
  }

  return (
    <YStack flex={1} testID="perp-desktop-table">
      {desktopHeader}
      <PerpTableScrollView
        onContentSizeChange={
          platformEnv.isNative ? undefined : handleDesktopContentSizeChange
        }
        contentContainerStyle={
          !platformEnv.isNative || showDesktopEmptyState
            ? { flexGrow: 1 }
            : undefined
        }
        style={{
          flex: 1,
        }}
        nestedScrollEnabled
        showsVerticalScrollIndicator
      >
        {showDesktopEmptyState ? (
          // Anchor empty content independently of column widths, fixed columns,
          // pagination and optional sub-tabs above the table.
          <YStack
            testID="perp-desktop-table-empty"
            flex={1}
            pt={Math.max(
              0,
              PERP_DESKTOP_EMPTY_STATE_TOP_INSET - desktopEmptyStateTopInset,
            )}
          >
            {desktopEmptyComponent}
          </YStack>
        ) : (
          desktopTable
        )}
      </PerpTableScrollView>
      {desktopPaginationFooter}
    </YStack>
  );
}
