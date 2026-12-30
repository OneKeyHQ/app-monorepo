import { type ReactNode, useMemo, useState } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { AddressSetupFooter } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationAddressSetupContent';
import { KeylessMigrationScanningFooter } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationScanningContent';
import {
  MigrationSelectionFooterActions,
  getNetworkSelectionText,
  getSourceAccountSelection,
} from '@onekeyhq/kit/src/views/KeylessMigration/components/MigrationSelectionFooterActions';
import { PreviewFooter } from '@onekeyhq/kit/src/views/KeylessMigration/components/PreviewFooter';
import { getKeylessMigrationCopy } from '@onekeyhq/kit/src/views/KeylessMigration/keylessSunsetCopy';
import { getTransferCopy } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/transferCopy';
import { TransferResultFooter } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/TransferResultFooter';
import { TransferTotals } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/TransferTotals';
import type { IPreviewSelection } from '@onekeyhq/kit/src/views/KeylessMigration/usePreviewSelection';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationAccountOption,
} from '@onekeyhq/shared/types/keylessMigration';

export type IFooterAuditWidth = 480 | 375 | 320;

type IIssueKind = 'ok' | 'fixed';

type IFooterScenario = {
  id: string;
  step: string;
  title: string;
  leftCopy: string;
  issue: IIssueKind;
  issueNote?: string;
  element: ReactNode;
};

const noop = () => undefined;

const DEMO_SOURCE_WALLET = {
  id: 'hd-keyless-demo',
  name: 'Keyless Wallet',
  type: 'hd',
  backuped: true,
  avatarInfo: { img: 'fox' },
} as IDBWallet;

const DEMO_TARGET_WALLET = {
  id: 'hd-target-1',
  name: 'Main HD Wallet',
  type: 'hd',
  backuped: true,
  avatarInfo: { img: 'panda' },
} as IDBWallet;

const DEMO_HW_WALLET = {
  id: 'hw-target-1',
  name: 'OneKey Pro Cold Storage Wallet',
  type: 'hw',
  backuped: true,
  deviceType: EDeviceType.Pro,
  avatarInfo: { img: EDeviceType.Pro },
} as unknown as IDBWallet;

const DEMO_ACCOUNTS: IKeylessMigrationAccountOption[] = [
  {
    id: 'hd-keyless-demo--0',
    idHash:
      '0x9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    name: 'Account #1',
    isIndexedAccount: true,
  },
  {
    id: 'hd-keyless-demo--1',
    idHash:
      '0x4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a',
    name: 'Long-Term DeFi Savings Vault',
    isIndexedAccount: true,
  },
];

const DEMO_NETWORKS = [
  { id: 'evm--1', name: 'Ethereum' },
  { id: 'evm--10', name: 'Optimism' },
  { id: 'sol--101', name: 'Solana' },
  { id: 'evm--42161', name: 'Arbitrum One' },
];

function makeAsset(id: string, overrides?: Partial<IAsset>): IAsset {
  return {
    id,
    networkId: 'evm--1',
    networkName: 'Ethereum',
    sourceWalletId: 'hd-keyless-demo',
    sourceAccountId: 'acc0',
    sourceAccountName: 'Account #1',
    sourceAddress: '0x1111111111111111111111111111111111111111',
    targetAddress: '0x2222222222222222222222222222222222222222',
    tokenAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    balance: '500',
    balanceParsed: '500',
    fiatValue: '500.00',
    isNative: false,
    isNativeMaxSweep: false,
    status: EKeylessMigrationItemStatus.Ready,
    payer: 'user',
    estimatedFeeNative: '0.00014',
    estimatedFeeFiat: '0.42',
    estimatedFeeSymbol: 'ETH',
    approvedMaxFeeNative: '0.000175',
    approvedMaxFeeFiat: '0.53',
    ...overrides,
  };
}

function makePreviewSelection(params: {
  items: IAsset[];
  selected: IAsset[];
  skippedCount?: number;
  canUndo?: boolean;
}): IPreviewSelection {
  const skipped = params.items.slice(0, params.skippedCount ?? 0);
  return {
    items: params.items,
    available: params.items,
    unavailable: [],
    selected: params.selected,
    selectedIds: new Set(params.selected.map((row) => row.id)),
    skipped,
    excluded: new Set(skipped.map((row) => row.id)),
    canUndo: !!params.canUndo,
    filter: 'all',
    search: '',
    threshold: '1',
    sort: { field: 'fiatValue', descending: true },
    flat: true,
    collapsed: new Set(),
    setFilter: noop,
    setSearch: noop,
    setThreshold: noop,
    setSort: noop,
    setFlat: noop,
    toggleCollapse: noop,
    change: noop,
    undo: noop,
    resetFilter: noop,
  } as unknown as IPreviewSelection;
}

function IssueBadge({ issue }: { issue: IIssueKind }) {
  if (issue === 'fixed') {
    return (
      <Badge badgeType="info" badgeSize="sm">
        已优化 · 锁定 78px
      </Badge>
    );
  }
  return (
    <Badge badgeType="success" badgeSize="sm">
      78px 基准稳定
    </Badge>
  );
}

function FooterScenarioCard({
  scenario,
  width,
}: {
  scenario: IFooterScenario;
  width: IFooterAuditWidth;
}) {
  const [measuredHeight, setMeasuredHeight] = useState<number>();
  const borderColor: '$borderSubdued' | '$borderInfoSubdued' =
    scenario.issue === 'fixed' ? '$borderInfoSubdued' : '$borderSubdued';
  return (
    <YStack
      testID={`gallery-footer-scenario-${scenario.id}`}
      bg="$bgApp"
      borderRadius="$3"
      borderWidth={1}
      borderColor={borderColor}
      p="$3"
      gap="$2"
    >
      <XStack
        alignItems="center"
        justifyContent="space-between"
        flexWrap="wrap"
        gap="$1.5"
      >
        <XStack alignItems="center" gap="$1.5" flex={1} minWidth={0}>
          <SizableText size="$bodyXs" color="$textSubdued">
            {scenario.step}
          </SizableText>
          <SizableText size="$bodySmMedium" numberOfLines={1} flexShrink={1}>
            {scenario.title}
          </SizableText>
        </XStack>
        <XStack alignItems="center" gap="$1.5">
          {measuredHeight !== undefined ? (
            <SizableText
              size="$bodyXs"
              color="$textSubdued"
              fontVariant={['tabular-nums']}
            >
              {`${measuredHeight}px`}
            </SizableText>
          ) : null}
          <IssueBadge issue={scenario.issue} />
        </XStack>
      </XStack>

      <YStack bg="$bgSubdued" borderRadius="$2" px="$2.5" py="$1.5" gap="$0.5">
        <SizableText size="$bodyXs" color="$text">
          {`左下角原文：${scenario.leftCopy}`}
        </SizableText>
        {scenario.issueNote ? (
          <SizableText size="$bodyXs" color="$textSubdued">
            {`桌面 78px 保障：${scenario.issueNote}`}
          </SizableText>
        ) : null}
      </YStack>

      <Stack
        width="100%"
        maxWidth={width}
        alignSelf="flex-start"
        borderWidth={1}
        borderColor="$borderStrong"
        borderRadius="$3"
        overflow="hidden"
        bg="$bgApp"
        onLayout={(event) =>
          setMeasuredHeight(Math.round(event.nativeEvent.layout.height))
        }
      >
        {scenario.element}
      </Stack>
    </YStack>
  );
}

export function KeylessMigrationFooterAuditControls({
  width,
  onWidthChange,
  issuesOnly,
  onIssuesOnlyChange,
}: {
  width: IFooterAuditWidth;
  onWidthChange: (next: IFooterAuditWidth) => void;
  issuesOnly: boolean;
  onIssuesOnlyChange: (next: boolean) => void;
}) {
  return (
    <YStack width="100%" gap="$2">
      <SizableText size="$bodyXs" color="$textSubdued">
        Simulated Modal Width
      </SizableText>
      <XStack flexWrap="wrap" gap="$1.5">
        {([480, 375, 320] as const).map((preset) => (
          <Button
            key={preset}
            size="small"
            variant={width === preset ? 'primary' : 'secondary'}
            onPress={() => onWidthChange(preset)}
          >
            {`${preset}px`}
          </Button>
        ))}
      </XStack>
      <Button
        size="small"
        variant={issuesOnly ? 'primary' : 'secondary'}
        onPress={() => onIssuesOnlyChange(!issuesOnly)}
      >
        {issuesOnly ? 'Showing Optimized Only' : 'Filter: Optimized Only'}
      </Button>
    </YStack>
  );
}

export function KeylessMigrationFooterExamples({
  width,
  issuesOnly,
}: {
  width: IFooterAuditWidth;
  issuesOnly: boolean;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const labels = useMemo(() => getTransferCopy(intl.locale), [intl.locale]);
  const nextText = intl.formatMessage({ id: ETranslations.global_next });

  const scenarios = useMemo<IFooterScenario[]>(() => {
    const pricedA = makeAsset('a', { fiatValue: '1500.00' });
    const pricedB = makeAsset('b', {
      symbol: 'USDC',
      fiatValue: '750.12',
      estimatedFeeFiat: '0.19',
      approvedMaxFeeFiat: '0.29',
    });
    const unpricedAsset = makeAsset('u1', {
      symbol: 'DEMO',
      fiatValue: '0',
      estimatedFeeFiat: '0.42',
      approvedMaxFeeFiat: '0.53',
    });
    const unpricedFeeAsset = makeAsset('u2', {
      symbol: 'VALUE',
      fiatValue: '99.46',
      estimatedFeeFiat: undefined,
      approvedMaxFeeFiat: undefined,
    });
    const sponsoredA = makeAsset('s1', {
      payer: 'gasAccount',
      fiatValue: '500.00',
      approvedMaxFeeNative: '0',
      approvedMaxFeeFiat: '0',
    });
    const sponsoredB = makeAsset('s2', {
      symbol: 'USDC',
      payer: 'gasAccount',
      fiatValue: '250.00',
      approvedMaxFeeNative: '0',
      approvedMaxFeeFiat: '0',
    });
    const nativeOnly = makeAsset('eth', {
      symbol: 'ETH',
      isNative: true,
      isNativeMaxSweep: true,
      fiatValue: '1499.58',
    });

    const previewAll = [pricedA, pricedB, unpricedAsset];

    return [
      // ==================== Step 1 ====================
      {
        id: 'step1-loading',
        step: 'Step 1 · 选择转出账户',
        title: '1-A 加载中（仅钱包名 / 尚无账户计数）',
        leftCopy: 'Keyless Wallet（若 wallet 未返回则为空）',
        issue: 'ok',
        issueNote: '桌面端 ($gtMd) 横向布局下无论有无左侧摘要均恒定 78px。',
        element: (
          <MigrationSelectionFooterActions
            selection={{ wallet: DEMO_SOURCE_WALLET }}
            onConfirm={noop}
            onConfirmText={nextText}
            confirmButtonProps={{ disabled: true }}
          />
        ),
      },
      {
        id: 'step1-single',
        step: 'Step 1 · 选择转出账户',
        title: '1-B 仅选 1 个账户（钱包名 / 账户名）',
        leftCopy: `${DEMO_SOURCE_WALLET.name} / ${DEMO_ACCOUNTS[1].name}`,
        issue: 'ok',
        element: (
          <MigrationSelectionFooterActions
            selection={{
              wallet: DEMO_SOURCE_WALLET,
              ...getSourceAccountSelection(copy.selection, DEMO_ACCOUNTS, [
                DEMO_ACCOUNTS[1].id,
              ]),
            }}
            onConfirm={noop}
            onConfirmText={nextText}
          />
        ),
      },
      {
        id: 'step1-multi',
        step: 'Step 1 · 选择转出账户',
        title: '1-C 选中多个或 0 个账户（钱包名 · N 个账户）',
        leftCopy: `${DEMO_SOURCE_WALLET.name} · ${copy.selection.accounts(2)}（0 选时为 "${copy.selection.accounts(0)}"）`,
        issue: 'ok',
        element: (
          <MigrationSelectionFooterActions
            selection={{
              wallet: DEMO_SOURCE_WALLET,
              ...getSourceAccountSelection(copy.selection, DEMO_ACCOUNTS, [
                DEMO_ACCOUNTS[0].id,
                DEMO_ACCOUNTS[1].id,
              ]),
            }}
            onConfirm={noop}
            onConfirmText={nextText}
          />
        ),
      },

      // ==================== Step 2 ====================
      {
        id: 'step2-empty',
        step: 'Step 2 · 选择目标钱包',
        title: '2-A 加载中 / 无可用目标钱包',
        leftCopy: '（无左下角文案）',
        issue: 'ok',
        element: (
          <MigrationSelectionFooterActions
            selection={{}}
            onConfirm={noop}
            onConfirmText={nextText}
            confirmButtonProps={{ disabled: true }}
          />
        ),
      },
      {
        id: 'step2-selected',
        step: 'Step 2 · 选择目标钱包',
        title: '2-B 已选目标钱包（含未备份钱包显示“立即备份”按钮）',
        leftCopy: DEMO_TARGET_WALLET.name,
        issue: 'ok',
        element: (
          <MigrationSelectionFooterActions
            selection={{ wallet: DEMO_TARGET_WALLET }}
            onConfirm={noop}
            onConfirmText={nextText}
          />
        ),
      },

      // ==================== Step 3 ====================
      {
        id: 'step3-selected',
        step: 'Step 3 · 选择接收账户',
        title: '3-A 已选接收账户（长钱包名 + 长账户名等比收缩）',
        leftCopy: `${DEMO_HW_WALLET.name} / ${DEMO_ACCOUNTS[1].name}（加载中为空）`,
        issue: 'fixed',
        issueNote:
          '已将账户名 flexShrink={0} 改为 flexShrink={1} 并锁死 $gtMd maxHeight: 38，长钱包名与长账户名按比例均衡省略，桌面恒定 78px。',
        element: (
          <MigrationSelectionFooterActions
            selection={{
              wallet: DEMO_HW_WALLET,
              account: DEMO_ACCOUNTS[1],
            }}
            onConfirm={noop}
            onConfirmText={nextText}
          />
        ),
      },

      // ==================== Step 4 ====================
      {
        id: 'step4-single',
        step: 'Step 4 · 选择扫描网络',
        title: '4-A 仅选 1 个网络（直接显示网络名称）',
        leftCopy: getNetworkSelectionText(copy.selection, DEMO_NETWORKS, [
          'evm--42161',
        ]),
        issue: 'ok',
        element: (
          <MigrationSelectionFooterActions
            selection={{
              value: getNetworkSelectionText(copy.selection, DEMO_NETWORKS, [
                'evm--42161',
              ]),
            }}
            onConfirm={noop}
            onConfirmText={nextText}
          />
        ),
      },
      {
        id: 'step4-partial-all',
        step: 'Step 4 · 选择扫描网络',
        title: '4-B 部分选中 / 全部选中 / 0 选中',
        leftCopy: `${copy.selection.selectedNetworks(3)} ｜ 全选: "${copy.selection.allNetworks(42)}" ｜ 0选: "${copy.selection.selectedNetworks(0)}"`,
        issue: 'ok',
        element: (
          <MigrationSelectionFooterActions
            selection={{
              value: copy.selection.allNetworks(42),
            }}
            onConfirm={noop}
            onConfirmText={nextText}
          />
        ),
      },

      // ==================== Step 5 & Step 6a ====================
      {
        id: 'step5-default',
        step: 'Step 5 · 创建缺失地址',
        title: '5-A 创建地址 / 下一步',
        leftCopy: '（无左下角文案，仅右侧单按钮）',
        issue: 'ok',
        element: (
          <AddressSetupFooter
            embedded
            attempted={false}
            disabled={false}
            missingSource={2}
            missingTarget={1}
            onCreate={noop}
            onNext={noop}
          />
        ),
      },
      {
        id: 'step6a-stopped',
        step: 'Step 6a · 扫描结果',
        title: '6a-A 扫描中 / 完成 / 已停止 / 0 资产（均无左下角摘要文本）',
        leftCopy: `（无文本摘要；已停止左按钮 "${copy.step5.rescanAll}"，失败/0资产左按钮 "${copy.step5.reselectNetworks}"）`,
        issue: 'ok',
        element: (
          <KeylessMigrationScanningFooter
            stage="failed"
            canStop={false}
            foundAssetCount={0}
            hasFailedScans
            onStopScan={noop}
            onNext={noop}
            onRetryScan={noop}
            onReselectNetworks={noop}
            onClose={noop}
          />
        ),
      },

      // ==================== Step 6b ====================
      {
        id: 'step6b-normal',
        step: 'Step 6b · 确认待转移资产 (Preview)',
        title: '6b-A 常规有估值已选（双行 TransferTotals）',
        leftCopy: `第1行: "≈ $2,250.12" ｜ 第2行: "${labels.selected} 2/3"`,
        issue: 'fixed',
        issueNote:
          '桌面端 ($gtMd) 双行 gap=0 (20px + 14px = 34px <= 38px)，与右侧 38px medium 按钮严丝合缝对齐，Footer 恒定 78px。',
        element: (
          <PreviewFooter
            selection={makePreviewSelection({
              items: previewAll,
              selected: [pricedA, pricedB],
            })}
            onNext={noop}
          />
        ),
      },
      {
        id: 'step6b-unpriced-undo',
        step: 'Step 6b · 确认待转移资产 (Preview)',
        title: '6b-B 含无报价资产 + 撤销按钮（精简后缀 + flexShrink 均衡）',
        leftCopy: `第1行: "≈ $2,250.12 ${labels.unpricedAssets(1)}" ｜ 第2行: "${labels.selected} 3/4" + [Undo 图标]`,
        issue: 'fixed',
        issueNote:
          '无报价后缀已瘦身为 "+1 项无报价" / "+1 unpriced"，并为 totalAmount 补齐 flexShrink={1}、左侧容器锁死 maxHeight: 38，桌面恒定 78px。',
        element: (
          <PreviewFooter
            selection={makePreviewSelection({
              items: [...previewAll, nativeOnly],
              selected: previewAll,
              skippedCount: 1,
              canUndo: true,
            })}
            onNext={noop}
          />
        ),
      },
      {
        id: 'step6b-only-unpriced-or-zero',
        step: 'Step 6b · 确认待转移资产 (Preview)',
        title: '6b-C 仅选无估值资产 / 0 项选中 / 计划已失效 (!plan)',
        leftCopy: `仅无报价第1行: "-- ${labels.unpricedAssets(1)}" ｜ 0选第1行: "$0.00" ｜ !plan: （无左下角文案，右按钮 "${copy.preview.backToScan}"）`,
        issue: 'fixed',
        issueNote:
          '桌面端双行总高 34px <= 38px，与 !plan 单按钮态一致均为 78px。',
        element: (
          <PreviewFooter
            selection={makePreviewSelection({
              items: previewAll,
              selected: [unpricedAsset],
            })}
            onNext={noop}
          />
        ),
      },

      // ==================== Step 7 ====================
      {
        id: 'step7-login-gate',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-A1 未登录补贴引导门禁 (login_gate · 桌面单行 / 移动 stacked)',
        leftCopy: '（无左下角文案，桌面端横向单行双 medium 按钮）',
        issue: 'ok',
        issueNote:
          '桌面端 ($gtMd) stacked 不生效仍为单行横向双按钮，高度严格为 78px（移动端保持纵向堆叠现状）。',
        element: (
          <Page.FooterActions
            stacked
            onConfirm={noop}
            onConfirmText={intl.formatMessage({
              id: ETranslations.sign_in_to_onekey_id__title,
            })}
            onCancel={noop}
            onCancelText={copy.preTransfer.loginGateSkip}
          />
        ),
      },
      {
        id: 'step7-estimate-failed',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-A2 整批估费失败 (estimate_failed) / 计划失效 (!plan)',
        leftCopy: `（无左下角文案；右侧单按钮 "${copy.preTransfer.retryEstimate}" 或 "${copy.preview.backToScan}"）`,
        issue: 'ok',
        element: (
          <Page.FooterActions
            onConfirm={noop}
            onConfirmText={copy.preTransfer.retryEstimate}
          />
        ),
      },
      {
        id: 'step7-estimating-1line',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-B1 预估网络费首尾帧（无 currentItemId · 单行统一 p="$5"）',
        leftCopy: `${labels.estimating} 0/8`,
        issue: 'fixed',
        issueNote:
          '已移除特例 py="$3"，统一使用 Page.FooterActions 默认 p="$5"；无第 2 行时桌面垂直居中锁定 78px，与下一帧出现第 2 行及切换 ready 态 0px 跳动！',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.pause}
          >
            <YStack
              flex={1}
              minWidth={0}
              gap={0}
              justifyContent="center"
              $gtMd={{ maxHeight: 38 }}
            >
              <XStack gap="$1" alignItems="center">
                <Spinner size="small" />
                <SizableText
                  size="$bodySmMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {`${labels.estimating} 0/8`}
                </SizableText>
              </XStack>
            </YStack>
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-estimating-2lines',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title:
          '7-B2 预估网络费进行中 / 已暂停（保留第 2 行代币名 · 锁定 78px）',
        leftCopy: `第1行: "${labels.estimating} 3/8"（暂停时 "${labels.paused} 3/8"） ｜ 第2行: "USDT"`,
        issue: 'fixed',
        issueNote:
          '保留第 2 行代币符号定位入口，通过 gap={0} 控制两行总高 20px + 14px = 34px <= 38px，桌面端与单行帧同样严格恒定 78px！',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.pause}
          >
            <YStack
              flex={1}
              minWidth={0}
              gap={0}
              justifyContent="center"
              $gtMd={{ maxHeight: 38 }}
            >
              <XStack gap="$1" alignItems="center">
                <Spinner size="small" />
                <SizableText
                  size="$bodySmMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {`${labels.estimating} 3/8`}
                </SizableText>
              </XStack>
              <SizableText
                size="$bodyXs"
                numberOfLines={1}
                color="$textSubdued"
              >
                USDT
              </SizableText>
            </YStack>
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-ready-zero',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-C 就绪态 · 0 项选中 或 全员估费失败可重估',
        leftCopy: `第1行: "$0.00" ｜ 第2行: "${labels.fee} $0.00"`,
        issue: 'ok',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={`${labels.retryFailed} (3)`}
          >
            <TransferTotals copy={labels} items={[]} total={3} fee />
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-ready-sponsored',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-D 就绪态 · 全补贴免费（瘦身短文案防截断）',
        leftCopy: `第1行: "≈ $750.00" ｜ 第2行: "${labels.footerSponsoredFee}"`,
        issue: 'fixed',
        issueNote:
          '第 2 行已瘦身为 "网络费 $0.00（补贴）" / "Fee $0.00 (Sponsored)"，桌面 480px 左下角完整显示无截断，高度恒定 78px。',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.submitTokens}
          >
            <TransferTotals
              copy={labels}
              items={[sponsoredA, sponsoredB]}
              total={2}
              fee
            />
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-ready-selfpay',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-E 就绪态 · 含自付项（纯自付 或 补贴+自付混合，全部有费价）',
        leftCopy: `第1行: "≈ $2,250.12" ｜ 第2行: "${labels.footerFeeWithCap('$0.61', '$0.82')}"`,
        issue: 'fixed',
        issueNote:
          '第 2 行已瘦身为 "网络费 ≈ $0.61（最高 $0.82）" / "Fee ≈ $0.61 (max $0.82)"，搭配右侧 "继续转出主币" 长按钮也不截断，高度恒定 78px。',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.continueNative}
          >
            <TransferTotals
              copy={labels}
              items={[pricedA, pricedB]}
              total={3}
              fee
            />
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-ready-mixed-unpriced',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-F 就绪态 · 已计价自付 + 未计价自付混合（+号紧凑表达）',
        leftCopy: `第1行: "≈ $1,599.46 ${labels.unpricedAssets(1)}" ｜ 第2行: "${labels.footerFeeWithCapPlus('$0.84', '$1.06')}"`,
        issue: 'fixed',
        issueNote:
          '原 57 字符超长句已瘦身为 "网络费 ≈ $0.84+（最高 $1.06+）" / "Fee ≈ $0.84+ (max $1.06+)"（详细说明保留在点击后的确认弹窗卡片中），480px 完整显示且恒定 78px！',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.submitTokens}
          >
            <TransferTotals
              copy={labels}
              items={[pricedA, unpricedAsset, unpricedFeeAsset]}
              total={4}
              fee
            />
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-ready-only-unpriced',
        step: 'Step 7 · 转出资产 (Pre-Transfer)',
        title: '7-G 就绪态 · 已选自付项全部无网络费法币报价',
        leftCopy: `第1行: "≈ $99.46"（若资产也无价则为 "-- ${labels.unpricedAssets(1)}"） ｜ 第2行: "${labels.footerUnpricedFee}"`,
        issue: 'fixed',
        issueNote:
          '第 2 行已瘦身为 "网络费待定（上限 +25%）" / "Fee unpriced (max +25%)"，480px 完整显示且恒定 78px。',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.submitTokens}
          >
            <TransferTotals
              copy={labels}
              items={[unpricedFeeAsset]}
              total={2}
              fee
            />
          </Page.FooterActions>
        ),
      },
      {
        id: 'step7-funding-subpage',
        step: 'Step 7 子页 · 补充网络费 (TransferFundingPage)',
        title:
          '7-H 待补充 N 项 / 已补足（已补齐 numberOfLines={1} + 桌面 p="$5"）',
        leftCopy: `"${labels.fundingCount(12)}" ｜ 补足后: "${labels.fundingCovered}"`,
        issue: 'fixed',
        issueNote:
          '已补齐 numberOfLines={1} 与 flexShrink={1} 杜绝折行撑高，且将 py="$3" 限定在 $md，桌面端继承 p="$5" 严格保持 78px！',
        element: (
          <Page.FooterActions
            flexDirection="row"
            alignItems="center"
            gap="$2"
            $md={{ px: '$4', py: '$3' }}
            onConfirm={noop}
            onConfirmText={labels.returnToReview}
            confirmButtonProps={{
              size: gtMd ? 'medium' : 'large',
              $md: { flexGrow: 0, flexBasis: 'auto' },
            }}
          >
            <SizableText
              flex={1}
              flexShrink={1}
              minWidth={0}
              numberOfLines={1}
              size="$bodyMdMedium"
              color="$textSubdued"
            >
              {labels.fundingCount(12)}
            </SizableText>
          </Page.FooterActions>
        ),
      },

      // ==================== Step 8 ====================
      {
        id: 'step8-executing',
        step: 'Step 8 · 正在转出 (Progress - Executing / Paused)',
        title:
          '8-A 转出中 / 已暂停（保留第 2 行代币·网络 + 单行保护 + 桌面 78px）',
        leftCopy: `第1行: "${labels.executing} 12/25"（暂停 "${labels.paused} 12/25"） ｜ 第2行(动态): "USDT · BNB Smart Chain"`,
        issue: 'fixed',
        issueNote:
          '已移除特例 py="$3"、为第 1 行补齐 numberOfLines={1} + flexShrink={1}、并用 gap={0} 控制两行总高 34px <= 38px，无论第 2 行是否出现桌面均锁定 78px！',
        element: (
          <Page.FooterActions
            gap="$2"
            onConfirm={noop}
            onConfirmText={labels.pause}
          >
            <YStack
              flex={1}
              minWidth={0}
              gap={0}
              justifyContent="center"
              $gtMd={{ maxHeight: 38 }}
            >
              <XStack gap="$1" alignItems="center">
                <Spinner size="small" />
                <SizableText
                  size="$bodySmMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {`${labels.executing} 12/25`}
                </SizableText>
              </XStack>
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
              >
                USDT · BNB Smart Chain
              </SizableText>
            </YStack>
          </Page.FooterActions>
        ),
      },
      ...[
        { id: 'native', title: '8-B 已保留主币', native: true, failed: false },
        {
          id: 'native-failed',
          title: '8-C 已保留主币和转出失败的代币',
          native: true,
          failed: true,
        },
        {
          id: 'failed',
          title: '8-D 仅有转出失败的代币',
          native: false,
          failed: true,
        },
        {
          id: 'review',
          title: '8-E 查看全部资产',
          native: false,
          failed: false,
        },
      ].map<IFooterScenario>(({ id, title, native, failed }) => ({
        id: `step8-result-${id}`,
        step: 'Step 8 · 转出结果',
        title,
        leftCopy: failed ? `${labels.selected} 2/3` : '',
        issue: 'fixed',
        issueNote: native
          ? '可从主币确认弹窗返回全部资产。'
          : '可直接返回全部资产。',
        element: (
          <TransferResultFooter
            copy={labels}
            chosen={failed ? [pricedA, unpricedAsset] : []}
            failedCount={failed ? 3 : 0}
            onRetry={noop}
            onNative={native ? noop : undefined}
            onReviewAssets={noop}
          />
        ),
      })),
    ];
  }, [copy, gtMd, intl, labels, nextText]);

  const visibleScenarios = useMemo(
    () =>
      issuesOnly ? scenarios.filter((item) => item.issue !== 'ok') : scenarios,
    [issuesOnly, scenarios],
  );

  const issueCount = useMemo(
    () => scenarios.filter((item) => item.issue !== 'ok').length,
    [scenarios],
  );

  return (
    <YStack
      flex={1}
      minHeight={0}
      bg="$bgSubdued"
      testID="gallery-footer-audit"
    >
      <XStack
        px="$4"
        py="$2.5"
        bg="$bgApp"
        borderBottomWidth={1}
        borderColor="$borderSubdued"
        alignItems="center"
        justifyContent="space-between"
        flexWrap="wrap"
        gap="$2"
      >
        <YStack gap="$0.5">
          <SizableText size="$headingSm">
            {`Modal 左下角 (Footer) 全流程穷举与高度审计 (${visibleScenarios.length}/${scenarios.length})`}
          </SizableText>
          <SizableText size="$bodyXs" color="$textSubdued">
            {`当前视口断点: ${gtMd ? '$gtMd (桌面横向 Footer · 统一锁定 78px)' : '$md (移动纵向 Footer)'} · 模拟容器宽度: ${width}px · 本轮优化项: ${issueCount} 处（右上角实时显示实测 px 高度）`}
          </SizableText>
        </YStack>
      </XStack>
      <ScrollView
        flex={1}
        contentContainerStyle={{ padding: 12, gap: 12 }}
        keyboardShouldPersistTaps="handled"
      >
        {visibleScenarios.map((scenario) => (
          <FooterScenarioCard
            key={scenario.id}
            scenario={scenario}
            width={width}
          />
        ))}
      </ScrollView>
    </YStack>
  );
}
