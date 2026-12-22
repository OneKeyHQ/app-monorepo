// An address in a breadcrumb keeps its scheme, host and path. The user name
// and password, the query and the fragment are cut: they may hold what a
// person typed, or a credential. An address without a host (blob:, data:,
// mailto: and the like) keeps its scheme alone.

// A text that starts with a scheme is one address as a whole, spaces of a
// decoded query included; one letter before the colon is a Windows drive, not
// a scheme. Inside other text an address ends at a space, and one with a
// query or a fragment takes the rest of its line with it. The length of a
// scheme is limited there, so the time for a long text grows with its length
// and not with the square of it.
const WHOLE_ADDRESS = /^[a-z][a-z\d+.-]+:\S/iu;
const ADDRESS_IN_TEXT =
  /[a-z][a-z\d+.-]{0,30}:\/\/[^\s"'<>?#]*(?:[?#][^\n]*)?/giu;
// A page title repeats what was searched for, and these two fields hold the
// query and the fragment next to an address that is already cut.
const DROPPED_FIELDS = new Set(['title', 'http.query', 'http.fragment']);
const MAX_DEPTH = 6;

function keepOriginAndPath(address: string): string {
  try {
    const { protocol, host, pathname } = new URL(address);
    return host ? `${protocol}//${host}${pathname}` : protocol;
  } catch {
    return address.split(/[?#]/u)[0].replace(/\/\/[^/]*@/u, '//');
  }
}

function cutText(text: string): string {
  return WHOLE_ADDRESS.test(text)
    ? keepOriginAndPath(text)
    : text.replace(ADDRESS_IN_TEXT, keepOriginAndPath);
}

function cutValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    return cutText(value);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cutValue(item, depth + 1));
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    // An error, an URL object or another instance: only its text is kept. One
    // that has no text is dropped: an error here would reach the code that
    // logs.
    try {
      return cutText(String(value));
    } catch {
      return undefined;
    }
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !DROPPED_FIELDS.has(key))
      .map(([key, item]) => [key, cutValue(item, depth + 1)]),
  );
}

export function keepBreadcrumbAddressOriginAndPath<
  T extends { message?: string; data?: Record<string, unknown> },
>(breadcrumb: T): T {
  return {
    ...breadcrumb,
    ...(typeof breadcrumb.message === 'string'
      ? { message: cutText(breadcrumb.message) }
      : {}),
    ...(breadcrumb.data
      ? { data: cutValue(breadcrumb.data, 0) as Record<string, unknown> }
      : {}),
  };
}
