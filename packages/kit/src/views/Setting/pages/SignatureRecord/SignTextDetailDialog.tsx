import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Dialog,
  Divider,
  IconButton,
  ScrollView,
  SegmentControl,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { buildSignTextDetail } from './signTextDetailModel';

import type { ISignTextNode, ISignTextValueKind } from './signTextDetailModel';

// GeistMono ships with every platform build; Web falls back to system monospace.
// Passed through `style`: Tamagui's fontFamily prop only resolves font tokens.
const MONO_FONT = platformEnv.isNative
  ? 'GeistMono-Regular'
  : 'GeistMono-Regular, ui-monospace, SFMono-Regular, Menlo, monospace';
const CONTENT_MAX_HEIGHT = 360;
const MONO_STYLE = { fontFamily: MONO_FONT } as const;
const TREE_INDENT = 12;

type IContentView = 'overview' | 'signed' | 'raw';

// A single ellipsis keeps monospace addresses tight (three dots are three cells).
function shortAddress(address: string) {
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function CopyButton({ text, testID }: { text: string; testID: string }) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  return (
    <IconButton
      testID={testID}
      variant="tertiary"
      size="small"
      icon="Copy3Outline"
      title={intl.formatMessage({ id: ETranslations.global_copy })}
      onPress={() => copyText(text)}
    />
  );
}

function SummaryRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <XStack
      minHeight="$12"
      py="$2.5"
      gap="$4"
      alignItems="center"
      justifyContent="space-between"
    >
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
      <XStack
        flex={1}
        gap="$2"
        alignItems="center"
        justifyContent="flex-end"
        minWidth={0}
      >
        {children}
      </XStack>
    </XStack>
  );
}

function Summary({ item }: { item: ISignedMessage }) {
  const intl = useIntl();
  return (
    <YStack bg="$bgSubdued" borderRadius="$3" borderCurve="continuous" px="$4">
      <SummaryRow
        label={intl.formatMessage({ id: ETranslations.global_network })}
      >
        <NetworkAvatar size={20} networkId={item.networkId} />
        <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
          {item.network?.name || item.networkId}
        </SizableText>
      </SummaryRow>
      <Divider />
      <SummaryRow
        label={intl.formatMessage({ id: ETranslations.global_account })}
      >
        <SizableText
          size="$bodyMdMedium"
          style={MONO_STYLE}
          numberOfLines={1}
          flexShrink={1}
        >
          {shortAddress(item.address)}
        </SizableText>
        <XStack mr="$-1.5">
          <CopyButton
            text={item.address}
            testID="signature-signed-text-detail-copy-address"
          />
        </XStack>
      </SummaryRow>
      <Divider />
      <SummaryRow label={intl.formatMessage({ id: ETranslations.global_date })}>
        <SizableText size="$bodyMdMedium" textAlign="right">
          {formatDate(new Date(item.createdAt))}
        </SizableText>
      </SummaryRow>
    </YStack>
  );
}

function NodeValue({
  value,
  kind,
}: {
  value: string;
  kind: ISignTextValueKind;
}) {
  const intl = useIntl();
  if (kind === 'empty')
    return (
      <SizableText size="$bodyMd" color="$textDisabled">
        -
      </SizableText>
    );
  if (kind === 'unlimited')
    return (
      <Badge badgeType="info" badgeSize="sm">
        {intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_amount_un_limit,
        })}
      </Badge>
    );
  if (kind === 'address')
    return (
      <XStack alignItems="center" gap="$1" mr="$-1.5">
        <SizableText size="$bodyMdMedium" style={MONO_STYLE}>
          {shortAddress(value)}
        </SizableText>
        <CopyButton
          text={value}
          testID="signature-signed-text-detail-copy-value"
        />
      </XStack>
    );
  return (
    <SizableText
      size="$bodyMdMedium"
      style={kind === 'number' ? MONO_STYLE : undefined}
      textAlign="right"
      flexShrink={1}
      className="break-all"
    >
      {value}
    </SizableText>
  );
}

function NodeList({ nodes }: { nodes: ISignTextNode[] }) {
  const visibleNodes = nodes.filter((node) => !node.undeclared);
  return (
    <YStack>
      {visibleNodes.map((node) =>
        node.type === 'group' ? (
          <YStack key={node.key} pt="$2">
            <SizableText size="$bodySmMedium" color="$textSubdued" pb="$1">
              {node.key}
            </SizableText>
            <YStack
              pl={TREE_INDENT}
              borderLeftWidth={1}
              borderColor="$borderSubdued"
            >
              <NodeList nodes={node.children} />
            </YStack>
          </YStack>
        ) : (
          <XStack
            key={node.key}
            minHeight="$9"
            py="$1"
            gap="$4"
            alignItems="center"
            justifyContent="space-between"
          >
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              flexShrink={0}
              maxWidth="45%"
              numberOfLines={1}
            >
              {node.key}
            </SizableText>
            <XStack flex={1} justifyContent="flex-end" minWidth={0}>
              <NodeValue value={node.value} kind={node.kind} />
            </XStack>
          </XStack>
        ),
      )}
    </YStack>
  );
}

function Overview({
  nodes,
  primaryType,
}: {
  nodes: ISignTextNode[];
  primaryType?: string;
}) {
  const visibleNodes = nodes.filter((node) => !node.undeclared);
  return (
    <YStack gap="$3">
      {primaryType ? (
        <XStack>
          <Badge badgeType="info" badgeSize="lg">
            {primaryType}
          </Badge>
        </XStack>
      ) : null}
      {visibleNodes.map((node, index) =>
        node.type === 'group' ? (
          // Top-level sections (domain, message) read as headed blocks.
          <Fragment key={node.key}>
            {index > 0 ? <Divider /> : null}
            <YStack gap="$1">
              <SizableText size="$headingSm">{node.key}</SizableText>
              <NodeList nodes={node.children} />
            </YStack>
          </Fragment>
        ) : (
          <NodeList key={node.key} nodes={[node]} />
        ),
      )}
    </YStack>
  );
}

function ContentBox({ children }: { children: ReactNode }) {
  return (
    <YStack
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      maxHeight={CONTENT_MAX_HEIGHT}
      overflow="hidden"
    >
      <ScrollView nestedScrollEnabled contentContainerStyle={{ padding: 16 }}>
        {children}
      </ScrollView>
    </YStack>
  );
}

function SignTextDetailContent({ item }: { item: ISignedMessage }) {
  const intl = useIntl();
  const detail = useMemo(() => buildSignTextDetail(item), [item]);
  const [view, setView] = useState<IContentView>('overview');
  const signed = item.signingContext?.signedPayload ?? item.message;
  const hasSeparatePayload = signed !== item.message;
  const selectedText = view === 'raw' ? item.message : signed;
  const options = useMemo(
    () => [
      {
        label: intl.formatMessage({ id: ETranslations.global_overview }),
        value: 'overview',
      },
      ...(hasSeparatePayload
        ? [
            {
              label: intl.formatMessage({
                id: ETranslations.settings_sign_text,
              }),
              value: 'signed',
            },
          ]
        : []),
      {
        label: intl.formatMessage({ id: ETranslations.raw_data__title }),
        value: 'raw',
      },
    ],
    [intl, hasSeparatePayload],
  );

  let content: ReactNode;
  if (view !== 'overview' && detail.raw !== undefined) {
    content = (
      <SizableText
        style={MONO_STYLE}
        fontSize={12}
        lineHeight={18}
        whiteSpace="pre-wrap"
        className="break-all"
        selectable
      >
        {selectedText}
      </SizableText>
    );
  } else if (detail.kind === 'text') {
    content = (
      <SizableText size="$bodyLg" selectable>
        {detail.text}
      </SizableText>
    );
  } else {
    content = (
      <Overview nodes={detail.overview} primaryType={detail.primaryType} />
    );
  }

  return (
    <YStack gap="$5" testID="signature-signed-text-detail">
      <Summary item={item} />
      <YStack gap="$3">
        <XStack alignItems="center" justifyContent="space-between" gap="$3">
          {detail.raw !== undefined ? (
            <SegmentControl
              exposePressedState
              fullWidth={hasSeparatePayload}
              flex={hasSeparatePayload ? 1 : undefined}
              value={view}
              options={options}
              onChange={(value) => setView(value as IContentView)}
            />
          ) : (
            <SizableText size="$headingSm">
              {intl.formatMessage({ id: ETranslations.dapp_connect_message })}
            </SizableText>
          )}
          <CopyButton
            text={selectedText}
            testID="signature-signed-text-detail-copy"
          />
        </XStack>
        <ContentBox>{content}</ContentBox>
      </YStack>
    </YStack>
  );
}

/** Full signed content: the card only previews the first lines. */
export function showSignTextDetailDialog(item: ISignedMessage) {
  Dialog.show({
    title: item.title,
    renderContent: <SignTextDetailContent item={item} />,
    showFooter: false,
    boundedSheetLayout: true,
    fixedHeaderFooterHeight: 'auto',
  });
}
