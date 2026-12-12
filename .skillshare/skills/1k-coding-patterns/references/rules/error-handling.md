# Error Handling

## OneKey Error Type Detection

Do not use `error instanceof SomeOneKeyError` to classify OneKey custom errors.
OneKey errors frequently cross background/main runtimes, RPC boundaries, native
bridges, or serialization layers, so the prototype chain may not survive.
Prefer helpers that inspect `error.className` / `error.name`.

```typescript
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';

function isLocalSecretEnvelopeUnavailable(error: unknown): boolean {
  return errorUtils.isErrorByClassName({
    error,
    className: EOneKeyErrorClassNames.LocalSecretEnvelopeUnavailable,
  });
}
```

Use existing domain helpers when available:

- Hardware errors: `deviceErrorUtils.isHardwareError()` and `isHardwareErrorByCode()`
- LSE recovery UI: `errorToastUtils.showLocalSecretEnvelopeErrorDialogIfNeeded()`
- Cancellation/toast suppression: central helpers in `errorToastUtils`

Third-party errors, such as SDK/library `NetworkError` classes, may still use
the library's `instanceof` check when the error object does not cross OneKey
RPC/bridge serialization boundaries. Direct `instanceof Error` is acceptable
for generic JavaScript checks such as reading a native `message` or `stack`; it
must not be used to decide OneKey custom error taxonomy.

## Recovery

- Handle only recognized recoverable failures. Propagate unknown errors.
- Use a fallback only when it is valid for the caller. Keep retries bounded
  and avoid replaying side effects.
- Use an error boundary for render failures and handle async failures at the
  owning action or data source. Keep logs free of raw user data and secrets.
