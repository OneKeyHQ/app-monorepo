import uriUtils from '../../../utils/uriUtils';
import { guardLogText } from '../../privacyGuard';

// The URL and title of an opened page are not under our control. They are masked
// here, so that the privacy guard does not report them as a mistake in the code
// that logs them.

export function getDappUrlForLog(url: string): string {
  return guardLogText(uriUtils.sanitizeUrlForTelemetry(url), 'server');
}

export function getDappTitleForLog(title: string, url?: string): string {
  return guardLogText(uriUtils.sanitizeTextForTelemetry(title, url), 'server');
}
