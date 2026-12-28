// cspell:words tokenholder
import { useCallback, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  IconButton,
  InteractiveIcon,
  Popover,
  ScrollView,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
  runAfterActionListClose,
  useClipboard,
  usePopoverContext,
} from '@onekeyhq/components';
import { useOverlayWidthClass } from '@onekeyhq/components/src/hooks/useOverlayWidthClass';
import {
  StockCorporateActionContent,
  StockTokenCorporateActionRow,
  getStockCorporateActionSubtitle,
} from '@onekeyhq/kit/src/components/StockTokenDividend';
import { formatStockShareRatio } from '@onekeyhq/kit/src/components/StockTokenDividend/multiplierChange';
import {
  StockTokenProtectionsContent,
  StockTokenProtectionsRow,
  hasStockTokenholderProtections,
} from '@onekeyhq/kit/src/components/StockTokenProtections';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { getValidStockTokenToAssetRatio } from '@onekeyhq/kit/src/views/Swap/utils/swapStockReviewUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IMarketStockTokenVariant } from '@onekeyhq/shared/types/marketV2';

import { MarketTooltipLabel } from '../../../components/MarketTooltipLabel';
import { useStockDetail } from '../../hooks/StockDetailContext';
import { getIssuerLabel } from '../TokenSelector/StockTokenVariantSelector';

import type { LayoutChangeEvent } from 'react-native';

// Matches the trade panel's own Output row (Figma 25672:55964).
const VALUE_FALLBACK = '--';
// Figma 25881:22529: the block matches the trade panel content width (344),
// rows are 20 high with a 14 gap and the card keeps a 16 inset. Pages also
// cap themselves at `100%`: a sheet on a narrow screen is less wide.
const POPOVER_WIDTH = 344;
const ADDRESS_FORMAT_OPTIONS = { leadingLength: 6, trailingLength: 4 };
const PRESSABLE_HOVER_STYLE = { opacity: 0.8 } as const;

// Backend sends the always-open range as "7 × 24"; both the design (Figma
// 25878:22064) and the sibling variant selector badge
// (StockTokenVariantSelector.tsx isAlwaysOpenVariant) surface it as "24/7".
// Any other range (e.g. "5 × 24") has no specified display form, so it passes
// through verbatim.
const ALWAYS_OPEN_DAYS_PATTERN = /^7\s*[x\u00d7]\s*24$/i;

function formatTradingHours(days?: string) {
  const normalizedDays = days?.trim();
  if (!normalizedDays) return VALUE_FALLBACK;
  return ALWAYS_OPEN_DAYS_PATTERN.test(normalizedDays)
    ? '24/7'
    : normalizedDays;
}

function InfoRow({
  label,
  labelTooltip,
  children,
  testID,
}: {
  label: string;
  labelTooltip?: string;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <XStack minHeight={20} alignItems="center" gap="$2" testID={testID}>
      {labelTooltip ? (
        <Stack flexShrink={0}>
          <MarketTooltipLabel tooltip={labelTooltip}>
            {label}
          </MarketTooltipLabel>
        </Stack>
      ) : (
        <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
          {label}
        </SizableText>
      )}
      <XStack
        flex={1}
        minWidth={0}
        alignItems="center"
        justifyContent="flex-end"
        gap="$1.5"
      >
        {children}
      </XStack>
    </XStack>
  );
}

function InfoValueText({ children }: { children: ReactNode }) {
  return (
    <SizableText
      size="$bodyMdMedium"
      color="$text"
      textAlign="right"
      numberOfLines={1}
      flexShrink={1}
    >
      {children}
    </SizableText>
  );
}

function StockTokenInfoContent({
  variant,
  stockId,
  isAnchoredPanel,
  onOpenCorporateActions,
  onOpenProtections,
}: {
  variant: IMarketStockTokenVariant;
  stockId?: string;
  isAnchoredPanel: boolean;
  onOpenCorporateActions: () => void;
  onOpenProtections: () => void;
}) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const { closePopover } = usePopoverContext();

  const website = variant.website?.trim();
  const handleOpenIssuerWebsite = useCallback(() => {
    if (!website) return;
    void runAfterActionListClose(
      () => closePopover?.(),
      () => openUrlExternal(website),
      { waitForAnimation: false },
    );
  }, [closePopover, website]);

  const handleCopyContractAddress = useCallback(() => {
    if (!variant.contractAddress) return;
    copyText(variant.contractAddress);
  }, [copyText, variant.contractAddress]);

  const ticker = stockId || variant.symbol || '';
  const sharesPerToken = getValidStockTokenToAssetRatio(
    variant.tokenToAssetRatio,
  );
  const tradingHours = formatTradingHours(variant.tradingHours?.days);

  return (
    <YStack
      testID="stock-token-info-content"
      width={isAnchoredPanel ? POPOVER_WIDTH : '100%'}
      maxWidth="100%"
      px={isAnchoredPanel ? '$4' : '$5'}
      py="$4"
      gap="$3.5"
    >
      <InfoRow
        label={intl.formatMessage({
          id: ETranslations.trade_stocks_token_issuer,
        })}
        testID="stock-token-info-issuer"
      >
        <XStack
          alignItems="center"
          gap="$1.5"
          minWidth={0}
          cursor={!platformEnv.isNative && website ? 'pointer' : undefined}
          hoverStyle={website ? PRESSABLE_HOVER_STYLE : undefined}
          testID="stock-token-info-issuer-link"
          onPress={website ? handleOpenIssuerWebsite : undefined}
        >
          {variant.issuerLogoUrl ? (
            <Token size="xxs" tokenImageUri={variant.issuerLogoUrl} />
          ) : null}
          <InfoValueText>{getIssuerLabel(variant.issuer)}</InfoValueText>
          {website ? (
            <Icon name="OpenOutline" size="$4" color="$iconSubdued" />
          ) : null}
        </XStack>
      </InfoRow>

      <InfoRow
        label={intl.formatMessage({
          id: ETranslations.trade_stocks_underlying_asset,
        })}
        testID="stock-token-info-underlying"
      >
        <InfoValueText>{ticker || VALUE_FALLBACK}</InfoValueText>
      </InfoRow>

      {sharesPerToken ? (
        <InfoRow
          label={intl.formatMessage({
            id: ETranslations.market_shares_per_token,
          })}
          labelTooltip={intl.formatMessage({
            id: ETranslations.market_shares_per_token_tooltip,
          })}
          testID="stock-token-info-shares"
        >
          <InfoValueText>
            {[formatStockShareRatio(sharesPerToken), ticker]
              .filter(Boolean)
              .join(' ')}
          </InfoValueText>
        </InfoRow>
      ) : null}

      <InfoRow
        label={intl.formatMessage({ id: ETranslations.trading_hours_title })}
        testID="stock-token-info-trading-hours"
      >
        <InfoValueText>{tradingHours}</InfoValueText>
      </InfoRow>

      <InfoRow
        label={intl.formatMessage({ id: ETranslations.global_network })}
        testID="stock-token-info-network"
      >
        {variant.networkLogoUrl ? (
          <Token size="xxs" tokenImageUri={variant.networkLogoUrl} />
        ) : null}
        <InfoValueText>{variant.networkName || VALUE_FALLBACK}</InfoValueText>
      </InfoRow>

      <InfoRow
        label={intl.formatMessage({
          id: ETranslations.trade_stocks_contract_address,
        })}
        testID="stock-token-info-contract"
      >
        {variant.contractAddress ? (
          <>
            <InfoValueText>
              {accountUtils.shortenAddress({
                address: variant.contractAddress,
                ...ADDRESS_FORMAT_OPTIONS,
              })}
            </InfoValueText>
            <InteractiveIcon
              testID="stock-token-info-contract-copy"
              icon="Copy3Outline"
              size="$4"
              onPress={handleCopyContractAddress}
            />
          </>
        ) : (
          <InfoValueText>{VALUE_FALLBACK}</InfoValueText>
        )}
      </InfoRow>
      <StockTokenProtectionsRow
        protections={variant.tokenholderProtections}
        inPopover
        onOpen={onOpenProtections}
      />
      {stockId && variant.contractAddress ? (
        <StockTokenCorporateActionRow
          token={{ ...variant, stockId }}
          inPopover
          onOpen={onOpenCorporateActions}
        />
      ) : null}
    </YStack>
  );
}

type IStockTokenInfoPage = 'info' | 'corporateActions' | 'protections';

export function StockTokenInfoPopover({ label }: { label?: ReactNode }) {
  const intl = useIntl();
  const { selectedTokenVariant, stockId } = useStockDetail();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<IStockTokenInfoPage>('info');
  const [infoPageHeight, setInfoPageHeight] = useState<number>();
  // The anchored panel on expanded windows draws no title header, so there
  // sub-pages carry their own title and back button.
  const isAnchoredPanel = useOverlayWidthClass() === 'expanded';
  const triggerTooltipText = intl.formatMessage({
    id: ETranslations.market_view_stock_token_details,
  });

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen) setPage('info');
    setOpen(nextOpen);
  }, []);
  const openCorporateActions = useCallback(
    () => setPage('corporateActions'),
    [],
  );
  const openProtections = useCallback(() => setPage('protections'), []);
  const goBack = useCallback(() => setPage('info'), []);
  const handleInfoPageLayout = useCallback((event: LayoutChangeEvent) => {
    setInfoPageHeight(event.nativeEvent.layout.height);
  }, []);

  const hasLabel = label !== undefined && label !== null;
  // The variant only goes missing while its request is in flight or after it
  // failed, so this is a loading window rather than a state to design around:
  // the same button, disabled, until there is something to open.
  if (!selectedTokenVariant) {
    if (!hasLabel) {
      return (
        <IconButton
          testID="stock-token-info-trigger-disabled"
          icon="InfoCircleOutline"
          size="small"
          variant="tertiary"
          accessibilityLabel={triggerTooltipText}
          disabled
        />
      );
    }
    return (
      <Button
        testID="stock-token-info-trigger-disabled"
        iconAfter="InfoCircleOutline"
        size="small"
        variant="tertiary"
        childrenAsText={false}
        disabled
      >
        {label}
      </Button>
    );
  }

  // The dividends row, the only way to this page, needs a stock id.
  const corporateActionsToken =
    page === 'corporateActions' && stockId
      ? { ...selectedTokenVariant, stockId }
      : undefined;
  const showProtections =
    page === 'protections' &&
    hasStockTokenholderProtections(selectedTokenVariant.tokenholderProtections);

  let content: ReactElement;
  if (corporateActionsToken) {
    if (isAnchoredPanel) {
      content = (
        <YStack
          testID="stock-token-info-corporate-actions"
          width={POPOVER_WIDTH}
          maxWidth="100%"
          p="$4"
          gap="$4"
        >
          <StockCorporateActionContent
            token={corporateActionsToken}
            showHeading
            onBack={goBack}
          />
        </YStack>
      );
    } else {
      // The phone sheet sizes itself to its content a few frames after a
      // change, so a page of another height would move it. Sub-pages
      // take the details page height and scroll what is longer.
      content = (
        <ScrollView
          testID="stock-token-info-corporate-actions"
          width="100%"
          height={infoPageHeight}
          nestedScrollEnabled
          contentContainerStyle={{ px: '$5', py: '$4', gap: '$4' }}
        >
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            testID="stock-token-info-corporate-actions-subtitle"
          >
            {getStockCorporateActionSubtitle(corporateActionsToken)}
          </SizableText>
          <StockCorporateActionContent
            token={corporateActionsToken}
            showHeading={false}
            onBack={goBack}
          />
        </ScrollView>
      );
    }
  } else if (showProtections) {
    if (isAnchoredPanel) {
      content = (
        <YStack
          testID="stock-token-info-protections"
          width={POPOVER_WIDTH}
          maxWidth="100%"
          p="$4"
          gap="$4"
        >
          <StockTokenProtectionsContent
            protections={selectedTokenVariant.tokenholderProtections}
            showHeading
            onBack={goBack}
          />
        </YStack>
      );
    } else {
      content = (
        <ScrollView
          testID="stock-token-info-protections"
          width="100%"
          height={infoPageHeight}
          nestedScrollEnabled
          contentContainerStyle={{ px: '$5', py: '$4', gap: '$4' }}
        >
          <StockTokenProtectionsContent
            protections={selectedTokenVariant.tokenholderProtections}
            showHeading={false}
            onBack={goBack}
          />
        </ScrollView>
      );
    }
  } else {
    content = (
      <YStack onLayout={handleInfoPageLayout}>
        <StockTokenInfoContent
          variant={selectedTokenVariant}
          stockId={stockId}
          isAnchoredPanel={isAnchoredPanel}
          onOpenCorporateActions={openCorporateActions}
          onOpenProtections={openProtections}
        />
      </YStack>
    );
  }

  let subPageTitle: string | undefined;
  if (corporateActionsToken) {
    subPageTitle = intl.formatMessage({
      id: ETranslations.stock_dividends_splits__title,
    });
  } else if (showProtections) {
    subPageTitle = intl.formatMessage({
      id: ETranslations.stock_tokenholder_protections__title,
    });
  }

  return (
    <Popover
      open={open}
      onOpenChange={handleOpenChange}
      title={
        subPageTitle ? (
          // One line, like the details title, so the sheet header keeps its
          // height across pages. The back button centers on the
          // title's 28pt line.
          <XStack alignItems="flex-start" gap="$1" ml="$-1.5">
            <Stack height="$7" justifyContent="center">
              <IconButton
                testID="stock-token-info-back"
                icon="ChevronLeftOutline"
                size="small"
                variant="tertiary"
                accessibilityLabel={intl.formatMessage({
                  id: ETranslations.global_back,
                })}
                hotKey
                onPress={goBack}
              />
            </Stack>
            <SizableText size="$headingXl" color="$text" flexShrink={1}>
              {subPageTitle}
            </SizableText>
          </XStack>
        ) : (
          intl.formatMessage({ id: ETranslations.trade_stocks_token_details })
        )
      }
      placement="bottom-end"
      floatingPanelProps={{ width: POPOVER_WIDTH }}
      renderTrigger={
        // Figma 26555:24748 - the price and the info glyph are one action, so
        // hovering anywhere over the pair lights the whole pill. The small
        // tertiary button already supplies every measurement the node asks
        // for: an 18px trailing icon $2 from the label, and a hover
        // background bled 4px/8px past the content by the variant's own
        // negative margins. Only the label keeps its own type, which is a
        // step larger than the button's default.
        // The hover hint rides on the trigger the same way an IconButton's
        // `title` does, so press still opens the popover (see ThemeButton for
        // the same pairing).
        // eslint-disable-next-line props-checker/validator -- Popover injects the trigger press handler.
        <Tooltip
          placement="top"
          // Interactive mode for its hover-intent delay, not for interactive content.
          hovering
          renderContent={
            <SizableText size="$bodySm">{triggerTooltipText}</SizableText>
          }
          renderTrigger={
            !hasLabel ? (
              <IconButton
                testID="stock-token-info-trigger"
                icon="InfoCircleOutline"
                size="small"
                variant="tertiary"
                accessibilityLabel={triggerTooltipText}
                hotKey
              />
            ) : (
              <Button
                testID="stock-token-info-trigger"
                iconAfter="InfoCircleOutline"
                size="small"
                variant="tertiary"
                childrenAsText={false}
              >
                {label}
              </Button>
            )
          }
        />
      }
      renderContent={content}
    />
  );
}
