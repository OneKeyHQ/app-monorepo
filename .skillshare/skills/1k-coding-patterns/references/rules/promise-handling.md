# Promise Handling

Await or return promises when callers depend on the outcome. For intentional
background work, use `void` and handle rejection in the task or with `.catch`.
The `void` operator alone does not catch errors.

Preserve the original failure when propagating errors across runtimes. See
[OneKey error handling](../error-handling.md). Avoid logging raw request
payloads, credentials or wallet data.
