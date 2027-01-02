import type {
  IKeylessMigrationAssetItem,
  IMigrationFailure,
  IMigrationNativeCheck,
} from '@onekeyhq/shared/types/keylessMigration';

export function getTransferCopy(locale: string) {
  const zh = locale.toLowerCase().startsWith('zh');
  const t = (cn: string, en: string) => (zh ? cn : en);
  return {
    count: (n: number) =>
      zh ? `${n} 项` : `${n} ${n === 1 ? 'item' : 'items'}`,
    all: t('全部', 'All'),
    selected: t('已选', 'Selected'),
    unselected: t('未选', 'Unselected'),
    small: t('小额资产', 'Small balances'),
    native: t('主币', 'Native coins'),
    token: t('代币', 'Tokens'),
    sponsored: t('网络费补贴', 'Fee sponsored'),
    uneconomic: t('费用 ≥ 到账价值', 'Fee ≥ value received'),
    unpriced: t('无法估值', 'Value unavailable'),
    unpricedAssets: (count: number) =>
      zh ? `+${count} 项无报价` : `+${count} unpriced`,
    blocked: t('暂时无法转出', 'Unavailable'),
    unsupported: t('无法转出', 'Unavailable'),
    insufficient: t('网络费不足', 'Insufficient network fee'),
    low: t('余额过低', 'Balance too low'),
    estimateFailed: t('估算失败', 'Estimate failed'),
    failed: t('转出失败', 'Transfer failed'),
    selection: t('选择状态', 'Selection'),
    assets: t('资产类型', 'Asset type'),
    valuation: t('价值判断', 'Value'),
    fee: t('网络费', 'Network fee'),
    outcome: t('转出状态', 'Transfer status'),
    selectAll: t('全选', 'Select all'),
    flat: t('全部资产', 'All assets'),
    grouped: t('按网络', 'By network'),
    sort: t('排序', 'Sort'),
    filter: t('筛选', 'Filter'),
    descending: t('从高到低', 'High to low'),
    ascending: t('从低到高', 'Low to high'),
    fiatValue: t('折算价值', 'Value'),
    balanceParsed: t('数量', 'Amount'),
    preview: t('预览待转移的资产', 'Review assets'),
    ready: t('转出资产', 'Transfer assets'),
    estimating: t('预估网络费', 'Estimate network fees'),
    executing: t('正在转出', 'Transferring'),
    result: t('转出结果', 'Transfer results'),
    paused: t('已暂停', 'Paused'),
    next: t('下一步', 'Next'),
    submit: t('确认转出', 'Transfer'),
    submitTokens: t('转出代币', 'Transfer tokens'),
    pause: t('暂停', 'Pause'),
    resume: t('继续', 'Resume'),
    retry: t('重试', 'Retry'),
    retryLater: t('稍后重试', 'Try again later'),
    viewDetails: t('查看详情', 'View details'),
    reviewAssets: t('查看全部资产', 'Review all assets'),
    cancel: t('取消', 'Cancel'),
    back: t('返回资产列表', 'Back to assets'),
    held: t('已保留主币', 'Reserved native coins'),
    heldReason: (
      reason: IKeylessMigrationAssetItem['nativeSkipReason'],
      explain = false,
    ) => {
      if (
        explain &&
        (reason === 'priorTokenUnresolved' ||
          reason === 'priorTokenUnavailable')
      )
        return t(
          '代币交易结果待核实。为保留转出代币所需的网络费，暂不转出相关地址的主币。请稍后重试。',
          'Some token transfers are unverified. Native coins will stay at those addresses to cover network fees. Try again later.',
        );
      switch (reason) {
        case 'priorNativePending':
          return explain
            ? t(
                '该地址已有主币转出交易确认中，请稍后重试。',
                'A native coin transfer from this address is pending. Try again later.',
              )
            : t('主币转出确认中', 'Native coin transfer pending');
        case 'priorNativeUnresolved':
          return explain
            ? t(
                '该地址已有主币转出交易结果待核实，暂不重复转出，请稍后重试。',
                'A previous native coin transfer from this address is unverified. To avoid sending twice, try again later.',
              )
            : t('主币转出结果待核实', 'Native coin transfer unverified');
        case 'priorTokenPending':
          return explain
            ? t(
                '代币仍在链上确认中，确认后可继续转出主币。',
                'Token transfers are pending. You can transfer native coins once they’re confirmed.',
              )
            : t('代币确认中', 'Confirming tokens');
        case 'priorTokenTransferFailed':
          return explain
            ? t(
                '代币转出失败，请先检查失败的交易。',
                'Check the failed token transfers before trying again.',
              )
            : t('代币转出失败', 'Token transfer failed');
        case 'priorTokenUnresolved':
          return t('代币提交结果待核实', 'Submission unverified');
        case 'priorTokenUnavailable':
          return t('暂时无法核实代币交易', 'Token status unavailable');
        case 'nativeBalanceUnavailable':
          return explain
            ? t(
                '暂时无法核实主币余额，请稍后重试。',
                'The native coin balance couldn’t be verified. Try again later.',
              )
            : t('暂时无法核实余额', 'Balance unavailable');
        default:
          return undefined;
      }
    },
    reservedReason: (reason: 'unselected' | 'failed', n: number) =>
      reason === 'unselected'
        ? t(`${n} 项代币未选`, `${n} unselected`)
        : t(`${n} 项转出失败`, `${n} failed`),
    submitted: t('已提交', 'Submitted'),
    simulatedTitle: t('模拟转账', 'Simulated'),
    simulated: t('模拟转账（未广播）', 'Simulated transfer (not broadcast)'),
    transferDetails: t('转账详情', 'Transfer details'),
    txid: 'TxID',
    copyTxid: t('复制 TxID', 'Copy TxID'),
    continueNative: t('继续转出主币', 'Transfer native coins'),
    recheckNative: t('重新检查并转出主币', 'Recheck and transfer native coins'),
    waitingTokens: (count: number) =>
      t(
        `正在等待 ${count} 项代币确认上链…`,
        `Waiting for ${count} token ${count === 1 ? 'confirmation' : 'confirmations'}…`,
      ),
    nativeBlocked: t('暂时无法转出主币', 'Native coin transfers unavailable'),
    nativeTitle: t('转出主币前确认', 'Review native coins'),
    nativeBackShort: t('返回', 'Back'),
    nativeRisk: t(
      '主币用于支付网络费。转出后，原地址可能无法转出剩余代币或取回 DeFi / DApp 中的资产。',
      'Native coins pay network fees. Without them, you may be unable to move remaining tokens or withdraw assets from DeFi or DApps.',
    ),
    nativeOmitted: t('未选择的代币', 'Unselected tokens'),
    nativeFailed: t('转出失败的代币', 'Failed token transfers'),
    nativeFailedHint: t(
      '转出主币后，这些代币将留在原地址，之后需先向原地址补充主币支付网络费才能转出。',
      'These tokens will stay at their original addresses. To move them later, you’ll need to send native coins back to cover network fees.',
    ),
    unavailableValueCount: (count: number) =>
      zh ? `（${count} 项无法估值）` : ` (${count} unpriced)`,
    nativeConfirm: t('仍要转出主币', 'Transfer'),
    reviewTitle: t('转出前确认', 'Review transfers'),
    acknowledge: t('确认继续', 'Confirm'),
    manualWithdrawal: t('需手动取回', 'Withdraw separately'),
    retryFailed: t('重估失败项', 'Retry failed estimates'),
    recheckTitle: t('重新估算网络费', 'Re-estimate network fees'),
    recheckReason: t(
      '上次转出时，部分资产的网络费或可用余额有变化。',
      'Fees or available balances changed during the last transfer.',
    ),
    send: t('仍要转出', 'Transfer anyway'),
    skip: t('本次不转出', 'Not transferring'),
    view: t('查看', 'View'),
    received: t('到账', 'Received'),
    cost: t('费用', 'Fee'),
    recheck: t('重新估算', 'Re-estimate'),
    fund: t('补充网络费', 'Add funds'),
    fundingTitle: t('补充网络费', 'Fund network fees'),
    manageFunding: t('去补充', 'Add funds'),
    addFunds: t('补充', 'Add'),
    fundingSearch: t('搜索网络、账户或地址', 'Network, account, address'),
    fundingEmpty: t('没有匹配的地址', 'No matching addresses'),
    fundingCovered: t('已补足', 'Covered'),
    returnToReview: t('返回确认页', 'Back to review'),
    fundingCount: (count: number) =>
      t(`待补充 ${count} 项`, `${count} to fund`),
    addressCount: (count: number) =>
      t(`${count} 个地址`, `${count} ${count === 1 ? 'address' : 'addresses'}`),
    fundingSummary: (networks: number, addresses: number) =>
      t(
        `${networks} 个网络 · ${addresses} 个地址`,
        `${networks} ${networks === 1 ? 'network' : 'networks'} · ${addresses} addresses`,
      ),
    skippedTransfers: (count: number) =>
      t(`将跳过 ${count} 笔转账`, `${count} transfers to skip`),
    refreshBalance: t('刷新余额', 'Refresh balances'),
    skipUnfunded: t('跳过并继续转出', 'Skip and transfer'),
    modify: t('返回修改', 'Go back'),
    missingFee: (amount: string) => t(`还差 ${amount}`, `Short by ${amount}`),
    unfundedCount: (count: number) =>
      t(`将跳过 ${count} 项`, `${count} to skip`),
    signing: t('签名中', 'Signing'),
    broadcasting: t('提交中', 'Submitting'),
    confirming: t('核对转出结果', 'Checking transfers'),
    building: t('正在准备', 'Preparing'),
    waiting: t('等待中', 'Waiting'),
    empty: t('没有符合条件的资产', 'No matching assets'),
    simulate: t('模拟转账', 'Simulate'),
    close: t('关闭', 'Close'),
    search: t('搜索资产', 'Search assets'),
    noPrice: t(
      '无法获取代币价格，转出仍可能产生网络费。',
      'The token price is unavailable. The transfer may still cost a network fee.',
    ),
    noFeePrice: t(
      '无法获取网络费的折算价格，无法判断这笔转出是否划算。',
      'The fiat value of the network fee is unavailable. Its cost cannot be compared with the transfer value.',
    ),
    feeLoss: t(
      '预计支付的费用不低于到账价值。',
      'The estimated cost is at least the value received.',
    ),
    estimateHelp: t(
      '没有获取到有效的网络费。请重新估算。',
      'A valid network fee could not be obtained. Estimate again.',
    ),
    insufficientHelp: t(
      '可在转出前按地址统一补充网络费，或跳过余额不足的代币。',
      'Add funds for this address during review or skip transfers it cannot cover.',
    ),
    lowHelp: t(
      '扣除网络费后没有可转出的余额。余额或网络费变化后可重新估算。',
      'No balance remains after the network fee. Re-estimate when the balance or fee changes.',
    ),
    subsidyHelp: t(
      '本笔网络费由补贴支付，签名前会再次核验。',
      'Sponsorship covers the network fee. It will be checked again before signing.',
    ),
    feeHelp: t(
      '签名前将重新估算网络费：在已授权上限内继续，超出上限或变为亏损将自动跳过。',
      'The network fee is rechecked before signing: it proceeds within the approved max cap and skips if exceeded or uneconomic.',
    ),
    sponsoredZeroFee: t(
      '网络费 $0.00 · 补贴失效自动跳过',
      'Network fee $0.00 · Skipped if sponsorship expires',
    ),
    estimatedFeeWithCap: (feeText: string, maxText: string) =>
      zh
        ? `预计网络费 ${feeText}（最高 ${maxText}）`
        : `Est. network fee ${feeText} (up to ${maxText})`,
    unpricedFeeSuffix: (count: number) =>
      zh
        ? `另 ${count} 项未计价（上限 +25%）`
        : `+${count} unpriced (up to +25%)`,
    unpricedFeeOnly: (count: number) =>
      zh
        ? `网络费 -- · ${count} 项未计价（单笔上限 +25%）`
        : `Network fee -- · ${count} unpriced (up to +25% each)`,
    footerSponsoredFee: t('网络费 $0.00（补贴）', 'Fee $0.00 (Sponsored)'),
    footerFeeWithCap: (feeText: string, maxText: string) =>
      zh
        ? `网络费 ≈ ${feeText}（最高 ${maxText}）`
        : `Fee ≈ ${feeText} (max ${maxText})`,
    footerFeeWithCapPlus: (feeText: string, maxText: string) =>
      zh
        ? `网络费 ≈ ${feeText}+（最高 ${maxText}+）`
        : `Fee ≈ ${feeText}+ (max ${maxText}+)`,
    footerUnpricedFee: t('网络费待定（上限 +25%）', 'Fee unpriced (max +25%)'),
    maxCapShort: (capText: string) =>
      zh ? `最高 ${capText}` : `up to ${capText}`,
    feeAuthTitle: t('网络费上限授权', 'Network fee cap authorization'),
    selfPaidItemsCount: (count: number) =>
      zh
        ? `自付 ${count} 项`
        : `${count} self-paid ${count === 1 ? 'item' : 'items'}`,
    sponsoredItemsCount: (count: number) =>
      zh
        ? `补贴 ${count} 项`
        : `${count} sponsored ${count === 1 ? 'item' : 'items'}`,
    feeAuthRuleHint: t(
      '签名前网络费在最高上限内自动继续；超限、变亏损或补贴失效将自动跳过，不额外扣费。',
      'Proceeds automatically within the max cap; skips without charging if exceeded, uneconomic, or if sponsorship expires.',
    ),
    nativeLowerFeeSweepHint: t(
      '签名前若网络费下降，将按更低实际费用扣除并全额转出剩余主币；超出最高上限将自动停止。',
      'If the network fee drops before signing, the lower fee applies and the full remaining balance is transferred; stops if the max cap is exceeded.',
    ),
    quoteStaleHint: t('网络费估算已过期', 'Fee estimate expired'),
    quoteChanged: t('网络费已更新', 'Network fees updated'),
    refreshingQuotes: t('正在重新估算网络费', 'Re-estimating network fees'),
    quoteRefreshScope: (count: number, selected: boolean, seconds: number) =>
      zh
        ? `上次估算已超过 ${seconds} 秒。要重新估算${selected ? '已选' : '全部'} ${count} 项的网络费吗？签名前仍会逐笔核对。`
        : `The estimate is over ${seconds} seconds old. Re-estimate fees for ${selected ? 'the' : 'all'} ${count}${selected ? ' selected' : ''} ${count === 1 ? 'asset' : 'assets'}? Fees are checked again before signing.`,
    refreshedFees: (count: number, failed: number, unselected: number) => {
      const parts = [
        zh
          ? `已重新估算 ${count} 项`
          : `Re-estimated fees for ${count} ${count === 1 ? 'asset' : 'assets'}`,
      ];
      if (failed) parts.push(zh ? `${failed} 项失败` : `${failed} failed`);
      if (unselected)
        parts.push(
          zh ? `${unselected} 项已取消勾选` : `${unselected} unselected`,
        );
      return parts.join(' · ');
    },
    quotesDowngradedNotice: (count: number) =>
      zh
        ? `${count} 项资产因费用超限、补贴失效或余额不足已自动取消勾选，请确认最新列表。`
        : `${count} ${count === 1 ? 'item was' : 'items were'} unselected due to higher fees, expired subsidy, or insufficient balance. Please review.`,
    quotesImprovedNotice: (count: number) =>
      zh
        ? `网络费下降，${count} 项未选资产现已划算，可按需手动勾选。`
        : `Network fees dropped: ${count} unselected ${count === 1 ? 'item is' : 'items are'} now economical to select manually.`,
    nativeQuoteChangedNotice: t(
      '资产列表或网络费已变化，请重新核对后再转出。',
      'The assets or network fees changed. Review them again before transferring.',
    ),
    checks: {
      omitted: t(
        '本次不转出未选择的代币',
        'I’ll leave unselected tokens behind.',
      ),
      failed: t(
        '本次不再处理转出失败的代币',
        'I won’t retry failed token transfers.',
      ),
      external: t(
        '我已检查 DeFi / DApp，确认没有需要取回的资产',
        'I’ve checked DeFi and DApps and have no assets left to withdraw.',
      ),
      networkFee: t(
        '我知道，之后如需转出剩余资产，可能要先向原地址补充主币以支付网络费。',
        'I understand I may need to send native coins back to the original addresses to pay network fees.',
      ),
    } satisfies Record<IMigrationNativeCheck, string>,
    failure: {
      subsidy: t(
        '网络费补贴已失效，请重新估算。',
        'Fee sponsorship expired. Estimate again.',
      ),
      higher: t(
        '网络费超出已授权上限，请重新估算。',
        'The network fee exceeded the approved max cap. Estimate again.',
      ),
      quote: t(
        '未能获取最新网络费。',
        'The latest network fee is unavailable.',
      ),
      amountChanged: t(
        '余额已变化，请重新确认可转出金额。',
        'The balance changed. Review the new amount.',
      ),
      priorTokenPending: t(
        '本笔尚未提交，请等待上一笔确认后重试。',
        'This transfer was not submitted. Retry after the previous transfer confirms.',
      ),
      uncertain: t(
        '无法核实上次提交结果。为避免重复转出，本次未再次签名。',
        'The previous submission could not be verified. No new signature was requested.',
      ),
      balance: t(
        '余额不足以支付网络费。',
        'Not enough balance to cover the network fee.',
      ),
      assetUnpriced: t('代币价格暂时不可用。', 'Token price unavailable.'),
      feeUnpriced: t(
        '网络费折算价格暂时不可用。',
        'Network fee price unavailable.',
      ),
      uneconomic: t(
        '费用已达到或超过到账价值。',
        'The fee now meets or exceeds the transfer value.',
      ),
    } satisfies Record<IMigrationFailure, string>,
    failureShort: {
      subsidy: t('补贴已失效', 'Subsidy expired'),
      higher: t('费用超上限', 'Fee exceeded cap'),
      quote: t('获取费用失败', 'Fee unavailable'),
      amountChanged: t('余额已变化', 'Balance changed'),
      priorTokenPending: t('等待上一笔确认', 'Awaiting prior transfer'),
      uncertain: t('结果待核实', 'Status unverified'),
      balance: t('网络费不足', 'Insufficient network fee'),
      assetUnpriced: t('代币无报价', 'Token price unavailable'),
      feeUnpriced: t('网络费无报价', 'Fee price unavailable'),
      uneconomic: t('费用 ≥ 到账价值', 'Fee ≥ value received'),
    } satisfies Record<IMigrationFailure, string>,
  };
}
export type ITransferCopy = ReturnType<typeof getTransferCopy>;
