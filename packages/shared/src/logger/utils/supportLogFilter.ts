// Outbound support archives use a positive schema. Log arguments and file
// names can contain arbitrary values, including values with no secret pattern.
const HEADER_LIMIT = 160;
const APP_HEADER = /^(\d{2}:\d{2}:\d{2}) \| (DEBUG|INFO|WARN|ERROR) : /;
const DESKTOP_HEADER =
  /^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})\] \[(debug|info|warn|error)\](?: |$)/;
const SUPPORT_SCOPES = new Set([
  'account',
  'app',
  'hardware',
  'ipTable',
  'notification',
  'setting',
  'swap',
  'transaction',
  'walletConnect',
]);

function supportLogLine(line: string): string {
  const header = APP_HEADER.exec(line) ?? DESKTOP_HEADER.exec(line);
  if (!header) return '';
  const scope = /^[a-zA-Z]+(?= => )/.exec(line.slice(header[0].length))?.[0];
  const category = scope && SUPPORT_SCOPES.has(scope) ? scope : 'app';
  return `${header[1]} | ${header[2].toUpperCase()} | ${category}\n`;
}

export function createSupportLogFilter() {
  let header = '';
  return {
    push: (chunk: string) => {
      const lines = chunk.split('\n');
      const tail = lines.pop() ?? '';
      if (!lines.length) {
        header = (header + tail.slice(0, HEADER_LIMIT)).slice(0, HEADER_LIMIT);
        return '';
      }
      const first = supportLogLine(header + lines[0].slice(0, HEADER_LIMIT));
      header = tail.slice(0, HEADER_LIMIT);
      return first + lines.slice(1).map(supportLogLine).join('');
    },
    finish: () => supportLogLine(header),
  };
}
