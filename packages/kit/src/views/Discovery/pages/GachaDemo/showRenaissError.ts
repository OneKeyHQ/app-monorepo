import axios from 'axios';

import { Toast } from '@onekeyhq/components';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';

function explain(error: unknown) {
  if (
    axios.isAxiosError<{
      message?: string;
      error?: string;
      code?: number | string;
    }>(error)
  ) {
    const detail = error.response?.data;
    return (
      (typeof detail?.message === 'string' && detail.message) ||
      (typeof detail?.error === 'string' && detail.error) ||
      (detail?.code !== undefined ? String(detail.code) : undefined) ||
      '无法连接 Gacha 服务，请稍后重试。'
    );
  }
  return error instanceof Error ? error.message : '请求失败，请重试。';
}

export function showRenaissError(error: unknown) {
  if (!errorToastUtils.wasAutoToastShown(error))
    Toast.error({ title: explain(error) });
}
