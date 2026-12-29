---
name: 1k-feature-guides
description: Source and workflows for chains, sockets, notifications, routes, state, storage and date formatting.
disable-model-invocation: true
---

# Feature entry points

| Task | Source | Workflow |
|---|---|---|
| Chain | [API hub](../../../packages/core/src/base/CoreChainApiHub.ts), [vault factory](../../../packages/kit-bg/src/vaults/factory.ts) | [Add a chain](references/rules/adding-chains.md) |
| Socket | [Event types](../../../packages/shared/types/socket.ts) | [Subscribe and acknowledge](references/rules/adding-socket-events.md) |
| Notifications | [Service](../../../packages/kit-bg/src/services/ServiceNotification/ServiceNotification.ts) | [Handle notifications](references/rules/notification-system.md) |
| Navigation | [Routes](../../../packages/kit/src/routes/) | [Register a page](references/rules/page-and-route.md) |

- [Global atoms](../../../packages/kit-bg/src/states/jotai/utils/index.ts) and [feature contexts](../../../packages/kit/src/states/jotai/utils/createJotaiContext.tsx)
- [Table store](../../../packages/kit-bg/src/dbs/simple/tableStore/), [map store](../../../packages/kit-bg/src/dbs/simple/mapStore/) and [snapshot cache](../../../packages/shared/src/storage/SnapshotCache/)
- [Date display](../../../packages/kit/src/hooks/useFormatDate.ts) and [formatters](../../../packages/shared/src/utils/dateUtils.ts)
