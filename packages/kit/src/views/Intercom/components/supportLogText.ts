import { useIntl } from 'react-intl';

// Draft copy, not in onekey-i18n yet (OK-67766). Once it is, every use becomes
// intl.formatMessage with the key of the same name and this file goes.
const DRAFT = {
  support_log_purpose__desc: [
    'Helps support find the cause',
    '帮助客服定位问题',
  ],
  support_log_preparing__status: ['Preparing…', '准备中…'],
  support_log_uploading__status: ['Uploading…', '上传中…'],
  support_log_uploading_percent__status: [
    'Uploading {percent}%',
    '上传中 {percent}%',
  ],
  support_log_confirming__status: ['Confirming…', '确认中…'],
  support_log_sent__status: ['Sent', '已发送'],
  support_log_upload_failed__status: ['Upload failed', '上传失败'],
  support_log_send_failed__status: ['Couldn’t send', '发送失败'],
  support_log_uploaded_at__title: ['Uploaded', '上传时间'],
} as const;

export function useSupportLogText() {
  const isChinese = useIntl().locale.startsWith('zh');
  return (key: keyof typeof DRAFT, percent?: number) =>
    DRAFT[key][isChinese ? 1 : 0].replace('{percent}', String(percent));
}
