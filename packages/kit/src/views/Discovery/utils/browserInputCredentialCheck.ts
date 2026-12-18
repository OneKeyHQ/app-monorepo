import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

// Percent-encoded bytes read as the text they encode. In a run that is no
// valid UTF-8, the ASCII characters are still decoded, and the other bytes
// are kept encoded.
function decodePercentEncoding(text: string): string {
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%[0-7][0-9A-Fa-f]/g, (byte) =>
        String.fromCharCode(parseInt(byte.slice(1), 16)),
      );
    }
  });
}

/**
 * The texts the browser checks for a wallet credential before it opens this
 * input; none when it opens the input without a check.
 *
 * - Input with a localhost host is checked as typed and, when it parses as a
 *   URL, by its decoded path, query and fragment: in the whole text, 32-byte
 *   hex after the host reads as part of a link, like a transaction id in a
 *   path.
 * - Other input is checked as typed when the browser searches for it.
 */
export function getInputTextsToCheck(
  input: string,
  options: { allowLocalhostUrl: boolean },
): string[] {
  if (uriUtils.isLocalhostUrl(input)) {
    const parsedUrl = uriUtils.safeParseURL(
      uriUtils.ensureHttpPrefix(input.trim()),
    );
    const rest = parsedUrl
      ? `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`
      : '';
    return rest && rest !== '/'
      ? [input, decodePercentEncoding(rest)]
      : [input];
  }
  return uriUtils.isWebSearchInput(input, options) ? [input] : [];
}

// Whether any of the texts holds a wallet credential, by the check the search
// requests use.
export async function hasWalletSecretInBrowserInput(
  texts: string[],
): Promise<boolean> {
  const answers = await Promise.all(
    texts.map((text) =>
      backgroundApiProxy.serviceDiscovery.isWalletSecretSearchInput(text),
    ),
  );
  return answers.includes(true);
}
