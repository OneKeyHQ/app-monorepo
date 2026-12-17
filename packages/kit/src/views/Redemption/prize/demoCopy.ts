// DEMO ONLY (OK-68864): App-side copy for the prize claim pages that has no
// onekey-i18n key yet. Each entry becomes a `redemption.prize_*` key before
// this ships; do not grow this file into a translation layer.
import { useMemo } from 'react';

import { useIntl } from 'react-intl';

const COPY = {
  submit: ['提交', 'Submit'],
  selectPlaceholder: ['请选择', 'Select'],
  dialCode: ['区号', 'Country code'],
  addressCountry: ['国家 / 地区', 'Country / region'],
  addressRegion: ['省 / 州', 'State / province'],
  addressCity: ['城市', 'City'],
  addressLine1: ['详细地址', 'Street address'],
  addressLine2: ['门牌、楼层等', 'Apt, suite, floor'],
  addressPostalCode: ['邮编', 'Postal code'],
  required: ['必填', 'Required'],
  invalidEmail: ['邮箱格式不对', 'Enter a valid email'],
  invalidPhone: ['手机号格式不对', 'Enter a valid phone number'],
  tooShort: ['至少 {n} 个字符', 'At least {n} characters'],
  tooLong: ['最多 {n} 个字符', 'At most {n} characters'],
  digitsOnly: ['只能填数字', 'Digits only'],
  alphanumericOnly: ['只能填字母和数字', 'Letters and digits only'],
  mustCheck: ['请先勾选确认', 'Please confirm to continue'],
  addressIncomplete: [
    '请填写国家 / 地区、城市和详细地址',
    'Enter the country / region, city and street address',
  ],
  confirmShipTitle: ['确认寄送到这个地址？', 'Ship to this address?'],
  confirmInfoTitle: ['确认提交？', 'Submit these details?'],
  confirmDescription: [
    '提交后不能修改。',
    'You can’t change them after submitting.',
  ],
  submitFailed: ['提交失败，请重试', 'Couldn’t submit. Try again.'],
  detailTitle: ['领取详情', 'Claim details'],
  yourDetails: ['填写的信息', 'Your details'],
  submittedAt: ['提交时间', 'Submitted on'],
  carrier: ['快递公司', 'Carrier'],
  trackingNo: ['快递单号', 'Tracking number'],
  statusSubmitted: ['已提交', 'Submitted'],
  statusShipped: ['已发货', 'Shipped'],
  statusCompleted: ['已完成', 'Completed'],
  statusRejected: ['已驳回', 'Rejected'],
  statusSubmittedDesc: [
    '我们会分批寄出，发货后这里会显示快递单号。',
    'We ship in batches. The tracking number shows here once it ships.',
  ],
  statusInfoSubmittedDesc: [
    '我们已收到你的信息。',
    'We have received your details.',
  ],
  statusShippedDesc: [
    '已寄出，可以用快递单号查询物流。',
    'On its way. Use the tracking number to follow it.',
  ],
  statusCompletedDesc: ['已处理完成。', 'All done.'],
  rejectedFallback: [
    '这次领取未通过，可以联系客服了解原因。',
    'This claim wasn’t approved. Contact support to find out why.',
  ],
  contactSupport: ['联系客服', 'Contact Support'],
  historyLoadFailed: ['奖品记录加载失败', 'Couldn’t load prize claims'],
  retry: ['重试', 'Retry'],
} as const;

export type IPrizeDemoCopyKey = keyof typeof COPY;

export function usePrizeDemoCopy() {
  const { locale } = useIntl();
  return useMemo(() => {
    const index = locale.toLowerCase().startsWith('zh') ? 0 : 1;
    return (key: IPrizeDemoCopyKey, values?: Record<string, string | number>) =>
      Object.entries(values ?? {}).reduce<string>(
        (text, [name, value]) => text.replace(`{${name}}`, String(value)),
        COPY[key][index],
      );
  }, [locale]);
}

export type IPrizeDemoCopy = ReturnType<typeof usePrizeDemoCopy>;
