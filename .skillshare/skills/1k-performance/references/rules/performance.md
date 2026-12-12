# Performance Optimization

## Compare the same workload

Keep build mode, device, data volume, navigation path and warm-up state
constant. Record baseline and candidate measurements, variance and visible
regressions. Use the [Account Selector harness](../../SKILL.md#account-selector-render-baseline)
for that flow. A smoke check with the regression gate disabled cannot establish a pass.

## Network fan-out and native work

A historical iPhone 7 AppHang involved 15 or more concurrent token-list updates.
Batching three updates at a time helped in that case. Treat those numbers as
a starting point for diagnosis. Compare request counts, payload sizes, native
calls, responsiveness and end-to-end completion before changing concurrency.
Preserve result ordering and failure semantics. Switching from `Promise.all`
to `Promise.allSettled` requires handling individual failures.

- On iOS and Android, profile `main` and `bg` separately. Trace repeated bridge
  calls and serialization costs before moving or batching data. Check resource
  ownership and shared native state across independent startup sequences.
- Defer non-urgent work with `await timerUtils.setTimeoutPromised()` from
  [timerUtils](../../../../../packages/shared/src/utils/timerUtils.ts) when a
  short yield is enough. Split CPU-heavy work into bounded chunks.
- Cancel stale requests, timers and subscriptions or ignore late results after
  account/network switches. Test out-of-order completion and unmount.

## Rendering and lists

- Compare React commit counts, fan-out and duration with input responsiveness
  and actual frame pacing. Use stable references or memoization when profiling
  identifies costly repeated work. Check hook dependencies and stale closures.
- Check [ListView](../../../../../packages/components/src/layouts/ListView/list.tsx)
  for the active list implementation and prop overrides. The FlatList
  `windowSize` default supplied here is 5 viewport lengths. Smaller windows
  trade memory for more mounting and possible blank frames during fast scrolling.
  Check stable keys, recycled rows, dynamic heights, image sizes and selection
  after scrolling. Measure the actual renderer before applying FlatList tuning.
- For web lists, assess `content-visibility: auto` with accurate intrinsic sizes.
  Check layout shifts and scroll restoration. For inactive tabs, dialogs and
  modal routes, inspect the existing visibility behavior before changing CSS.
  Verify focus, hit testing and row measurements after showing the content.
  See [web modal navigation](../../../../../packages/components/src/layouts/Navigation/Modal/createWebModalNavigator.tsx)
  and [tab list measurement](../../../../../packages/components/src/composite/Tabs/List.tsx).

## Instrumentation

Use React Profiler for component rendering and OneKey marks for operation
boundaries. Confirm monitoring is enabled and both marks are present before
drawing conclusions. Keep wallet data out of mark names and detail payloads.

```typescript
import { perfMark } from '@onekeyhq/shared/src/performance/mark';

perfMark('token-list-load:start');
try {
  await loadTokens();
} finally {
  perfMark('token-list-load:end');
}
```

## Related Documentation

- [Promise Handling](../../../1k-coding-patterns/references/rules/promise-handling.md) - Async patterns and error handling
- [React Components](../../../1k-coding-patterns/references/rules/react-components.md) - Component structure and hooks
- [Error Handling](../../../1k-coding-patterns/references/rules/error-handling.md) - Error boundaries and recovery

## External References

- [React Native Performance](https://reactnative.dev/docs/performance)
- [React Profiler API](https://react.dev/reference/react/Profiler)
- [FlashList Documentation](https://shopify.github.io/flash-list/)
