import { getUAParserResult } from '@onekeyhq/shared/src/appDeviceInfo/utils/uaParser';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Joined by no-break spaces: a name and its version stay on one line.
const join = (...values: (string | undefined)[]) =>
  values.filter(Boolean).join('\u00A0');

function getDesktopSystem() {
  const { platform, systemVersion } = globalThis.desktopApi ?? {};
  const names: Record<string, string> = {
    darwin: 'macOS',
    win32: 'Windows',
    linux: 'Linux',
  };
  return join(names[platform ?? ''] ?? platform, systemVersion);
}

async function getBrowserSystem() {
  const { browser, os } = await getUAParserResult();
  // Browsers without client hints report a fixed macOS or Windows version.
  const osVersion = 'userAgentData' in navigator ? os.version : undefined;
  return [join(browser.name, browser.major), join(os.name, osVersion)]
    .filter(Boolean)
    .join(' · ');
}

// "6.9.0 (2026122401) · Desktop · macOS 26.1"
// "6.9.0 (2026122401) · Extension · Chrome 143 · macOS 26.1"
export async function getSupportAppInfo() {
  const { version, buildNumber, isDesktop, isExtension } = platformEnv;
  let platform = 'Web';
  if (isDesktop) platform = 'Desktop';
  if (isExtension) platform = 'Extension';
  // Support opens without these details rather than not at all.
  const system = isDesktop
    ? getDesktopSystem()
    : await getBrowserSystem().catch(() => '');
  return [join(version, buildNumber && `(${buildNumber})`), platform, system]
    .filter(Boolean)
    .join(' · ');
}
