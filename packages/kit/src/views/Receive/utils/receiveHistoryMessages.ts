import { ETranslationsMock } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

// Local copy for review until the translated keys are available.
const chinese = {
  [ETranslationsMock.receive_history__title]: '收款记录',
  [ETranslationsMock.receive_history_empty__title]: '暂未查到近期收款',
  [ETranslationsMock.receive_history_empty__desc]:
    '新转账可能稍有延迟。可核对付款的币种和网络，或在区块链浏览器中查看。',
  [ETranslationsMock.receive_history_failed__title]: '查询失败',
  [ETranslationsMock.receive_history_failed__desc]:
    '暂时无法确认是否到账，请重试，或在区块链浏览器中核对。',
  [ETranslationsMock.receive_history_older__action]: '查看更早记录',
  [ETranslationsMock.receive_history_pending__title]: '尚未到账',
  [ETranslationsMock.receive_history_stale__msg]: '更新失败，以下为上次结果',
  [ETranslationsMock.receive_history_address_scope__desc]:
    '列表包含此账户的所有地址，区块链浏览器只显示当前地址。',
} as const;

export function receiptMessage(intl: IntlShape, id: keyof typeof chinese) {
  return intl.locale.startsWith('zh') ? chinese[id] : id;
}
