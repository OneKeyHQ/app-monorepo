import platformEnv from '../platformEnv';

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function isDemoMockEnabled(): boolean {
  return Boolean(platformEnv.isDev && process.env.ONEKEY_DEMO_MOCK === 'true');
}

export function isMockHardwareEnabled(): boolean {
  if (!platformEnv.isDev) {
    return false;
  }
  if (process.env.ONEKEY_MOCK_HARDWARE === 'true') {
    return true;
  }
  if (process.env.ONEKEY_MOCK_HARDWARE === 'false') {
    return false;
  }
  return isDemoMockEnabled();
}

export function getDemoMockServerUrl(): string {
  const raw = process.env.ONEKEY_MOCK_SERVER_URL || 'http://127.0.0.1:18080';
  return trimTrailingSlash(raw);
}

export function getDemoMockWsUrl(): string {
  const serverUrl = getDemoMockServerUrl();
  if (serverUrl.startsWith('https://')) {
    return serverUrl.replace(/^https:\/\//, 'wss://');
  }
  if (serverUrl.startsWith('http://')) {
    return serverUrl.replace(/^http:\/\//, 'ws://');
  }
  return serverUrl;
}
