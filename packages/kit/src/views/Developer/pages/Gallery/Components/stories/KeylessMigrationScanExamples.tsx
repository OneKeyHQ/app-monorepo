import { useState } from 'react';

import { useIntl } from 'react-intl';

import { Select, Stack } from '@onekeyhq/components';
import type { IKeylessMigrationScanningContentProps } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationScanningContent';
import {
  EKeylessMigrationPhase,
  type IKeylessMigrationFilteredToken,
} from '@onekeyhq/shared/types/keylessMigration';

const EXAMPLES = [
  ['partial', '0 项 · 部分查询失败', 'Empty · partial failure'],
  ['empty', '0 项 · 全部查询成功', 'Empty · checks complete'],
  ['unavailable', '全部查询失败', 'All checks failed'],
  ['noAddress', '无可扫描地址', 'No addresses'],
  ['interrupted', '扫描异常中断', 'Scan interrupted'],
  ['holdings', '仅有特殊持仓', 'Other holdings only'],
  ['filtered', '仅有高风险代币', 'Filtered tokens only'],
  [
    'filteredWithAssets',
    '有资产 · 已过滤高风险代币',
    'Assets · high-risk tokens filtered',
  ],
  ['stoppedEmpty', '0 项 · 中途停止', 'Empty · stopped'],
  ['stoppedEarly', '首次查询前停止', 'Stopped before first check'],
  ['found', '有资产 · 部分查询失败', 'Assets · partial failure'],
  ['complete', '有资产 · 全部查询成功', 'Assets · checks complete'],
  ['preparing', '准备扫描', 'Preparing'],
  ['scanning', '扫描中', 'Scanning'],
  ['stopping', '正在停止', 'Stopping'],
  ['stopped', '有资产 · 中途停止', 'Assets · stopped'],
  ['mixed', '中途停止 · 部分查询失败', 'Stopped · partial failure'],
] as const;

type IExample = (typeof EXAMPLES)[number][0];
const FAILURES = [
  ['evm--10', 'Optimism'],
  ['btc--0', 'Bitcoin'],
  ['evm--1', 'Ethereum'],
  ['evm--137', 'Polygon'],
  ['evm--42161', 'Arbitrum One'],
].map(([networkId, networkName], index) => ({
  networkId,
  networkName,
  accountId: 'acc0',
  accountName: 'Account #1',
  errorMessage: index === 0 ? 'RPC timeout' : 'Balance query failed',
}));

export function useScanExamples(
  onComplete: () => void,
  filteredTokens: IKeylessMigrationFilteredToken[],
) {
  const zh = useIntl().locale.toLowerCase().startsWith('zh');
  const [example, setExample] = useState<IExample>('scanning');
  const [autoAdvanced, setAutoAdvanced] = useState(false);
  const [retried, setRetried] = useState(false);
  const [recovery, setRecovery] = useState<'again' | 'empty' | 'found'>(
    'again',
  );
  const choose = (next: IExample) => {
    setAutoAdvanced(next === 'complete');
    setExample(next === 'complete' ? 'scanning' : next);
    if (next === 'complete') onComplete();
    setRetried(false);
  };
  const stopped = ['stopped', 'stoppedEmpty', 'stoppedEarly', 'mixed'].includes(
    example,
  );
  const pending = stopped
    ? FAILURES.slice(example === 'stoppedEarly' ? 0 : -2).map(
        ({ networkId }) => networkId,
      )
    : [];
  let failures: typeof FAILURES = [];
  if (example === 'unavailable') failures = FAILURES;
  else if (['partial', 'found', 'mixed'].includes(example))
    failures = FAILURES.slice(0, 2);
  const running = example === 'scanning' || example === 'stopping';
  const found =
    running ||
    ['found', 'stopped', 'mixed', 'filteredWithAssets'].includes(example);
  const filtered = example === 'filtered' || example === 'filteredWithAssets';
  const retry = () => {
    if (recovery === 'again') {
      setRetried(true);
    } else if (stopped) {
      choose('stopped');
    } else {
      choose(found || recovery === 'found' ? 'complete' : 'empty');
    }
  };
  let stage: IKeylessMigrationScanningContentProps['stage'] = 'completed';
  if (example === 'preparing' || example === 'scanning') stage = 'scanning';
  else if (example === 'stopping') stage = 'stopping';
  else if (stopped) stage = 'stopped';
  else if (example === 'interrupted') stage = 'failed';
  const total = ['preparing', 'noAddress', 'interrupted'].includes(example)
    ? 0
    : 10;
  let checked = total - 2 * (pending.length + failures.length);
  if (running) checked = 4;
  const completed = found ? 'complete' : 'empty';
  const content: IKeylessMigrationScanningContentProps = {
    stage,
    retried,
    phase:
      example === 'preparing'
        ? EKeylessMigrationPhase.Idle
        : EKeylessMigrationPhase.Scanning,
    scanTotalCount: total,
    scanScannedCount: checked,
    scanCurrentAccountName: 'Account #1',
    scanCurrentNetworkName: 'Ethereum',
    foundAssetCount: found ? 4 : 0,
    remainingNetworkIds: pending,
    failedScans: failures,
    filteredRiskyCount: filtered ? filteredTokens.length : 0,
    filteredRiskyTokens: filtered ? filteredTokens : undefined,
    nonDirectHoldings:
      example === 'holdings'
        ? {
            hasAny: true,
            defiPositionCount: 1,
            defiFiatValue: '200',
            perpsEquityUsd: '0',
            nftCount: 2,
          }
        : undefined,
    onRetryFailedNetworks: retry,
    onScanRemainingNetworks: () =>
      choose(failures.length ? 'found' : completed),
    onRetryScan: stage === 'failed' ? retry : () => choose('scanning'),
  };
  const controls = (
    <>
      <Stack width="100%" maxWidth={300}>
        <Select
          title={zh ? '扫描场景' : 'Scan scenario'}
          testID="gallery-scan-example"
          items={EXAMPLES.map(([value, cn, en]) => ({
            value,
            label: zh ? cn : en,
          }))}
          value={example}
          onChange={choose}
          defaultTriggerInputProps={{ size: 'small' }}
        />
      </Stack>
      {failures.length || stage === 'failed' ? (
        <Stack width="100%" maxWidth={300}>
          <Select
            title={zh ? '重试结果' : 'Retry result'}
            testID="gallery-scan-retry-result"
            items={[
              {
                value: 'again',
                label: zh ? '重试后仍失败' : 'Retry · still fails',
              },
              {
                value: 'empty',
                label: zh ? '重试后未发现新资产' : 'Retry · no new assets',
              },
              {
                value: 'found',
                label: zh ? '重试后发现资产' : 'Retry · assets found',
              },
            ]}
            value={recovery}
            onChange={setRecovery}
            defaultTriggerInputProps={{ size: 'small' }}
          />
        </Stack>
      ) : null}
    </>
  );
  return { content, controls, choose, autoAdvanced };
}
