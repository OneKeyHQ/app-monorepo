# React Components

Use named React imports, named component exports and typed props on function
components. Avoid `FC`. Follow the existing public API if converting a component.

## OneKey async hooks

`usePromiseResult` and its alias `useAsyncCall` both come from
`@onekeyhq/kit/src/hooks/usePromiseResult`. See
[the hook implementation](../../../../../packages/kit/src/hooks/usePromiseResult.ts)
for defaults, return fields, focus and polling behavior.

- Include the inputs that invalidate the result in the dependency array.
- Effects can run on mount, dependency changes, focus or reconnect.
  `runImmediatelyOnMount` changes scheduling. Keep actions that require an
  explicit user gesture in the event handler.
- Check whether loading is tracked and distinguish a missing result from an
  empty one. Test switching accounts or networks while a request is in flight.
- Clean up subscriptions and pending callbacks. Use stable references when
  required by a consumer or dependency array.
