import axios from 'axios';

import { Toast } from '@onekeyhq/components';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';

function explain(error: unknown) {
  if (axios.isAxiosError<{ error?: string; code?: string }>(error)) {
    const detail = error.response?.data;
    return (
      (typeof detail?.error === 'string' && detail.error) ||
      detail?.code ||
      '无法连接 Renaiss，请检查本机代理后重试。'
    );
  }
  return error instanceof Error ? error.message : '请求失败，请重试。';
}

export function showRenaissError(error: unknown) {
  if (!errorToastUtils.wasAutoToastShown(error))
    Toast.error({ title: explain(error) });
}
