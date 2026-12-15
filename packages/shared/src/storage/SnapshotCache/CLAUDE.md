# Snapshot cache namespaces

Everything stored through this layer is a disposable cache. See the contract on
`INamespacedSnapshotCacheConfig` in `types.ts`.

## Out of scope for review

Do not ask for durability guarantees on data in a snapshot namespace. These are
expected and acceptable:

- A write that fails, is refused for size, or is lost before it reaches disk.
- A migration into a namespace that does not complete; the data is refetched.
- An expired or evicted record the idle sweep has not reclaimed yet.
- A cold start that reads nothing because storage was slow; it is a cache miss.

Do not suggest write confirmation, flush waits, retries, tombstones or fallback
copies for these cases.

## In scope for review

Do flag these:

- Data that cannot be rebuilt (user settings, keys, user input) stored in a
  snapshot namespace.
- A user-requested clear ("Clear cache", app reset) that
  leaves the records it covers readable, in this session (for example an
  in-flight write or read restoring them) or after a restart (for example a
  queued delete that is lost when the app closes).
- A new namespace missing from `SNAPSHOT_CACHE_NAMESPACES`, so app reset and
  the idle sweep never see it.
- A reader whose freshness window is longer than the namespace's `maxAgeMs`.
- Stale cached data shown as live without being replaced once live data
  arrives.
