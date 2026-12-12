# Error Handling

Preserve the failure across RPC and native bridges. Classify OneKey errors
with [the shared helpers](rules/error-handling.md#onekey-error-type-detection)
and surface actionable, localized messages without exposing sensitive data.

For [async read hooks](rules/react-components.md#onekey-async-hooks), distinguish
loading, empty and failure states. Keep a failed refresh from silently turning
a known balance into zero. Check the caller's retry and stale-data behavior.
