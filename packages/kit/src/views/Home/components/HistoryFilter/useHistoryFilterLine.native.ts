// The filter row is web-only.
export function useHistoryFilterLine() {
  return {
    lineRef: (_node: unknown) => undefined,
    focusFirstChip: () => undefined,
  };
}

export function focusHistoryFilterChip(_testID?: string) {}
