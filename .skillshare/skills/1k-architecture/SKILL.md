---
name: 1k-architecture
description: OneKey monorepo architecture, project structure, package relationships, and import hierarchy rules.
allowed-tools: Read, Grep, Glob
---

# OneKey Architecture Overview

## Platform Structure
- **`apps/desktop/`** - Electron desktop app (Windows, macOS, Linux)
- **`apps/mobile/`** - React Native mobile app (iOS, Android)
- **`apps/ext/`** - Browser extension (Chrome, Firefox, Edge, Brave)
- **`apps/web/`** - Progressive web application
- **`apps/web-embed/`** - Embeddable wallet components

## Core Packages
- **`packages/core/`** - Blockchain protocol implementations, cryptography, hardware wallet communication
- **`packages/kit/`** - Application logic, state management, API integrations
- **`packages/kit-bg/`** - Background services and workers
- **`packages/components/`** - Tamagui-based cross-platform UI components
- **`packages/shared/`** - Platform abstractions, utilities, build configurations
- **`packages/qr-wallet-sdk/`** - Air-gapped wallet QR communication

## Package boundaries

Use the [dependency matrix](../../../CLAUDE.md#import-hierarchy) for new imports.
Check re-exports and cycles when moving code across packages. Prefer workspace imports (`@onekeyhq/...`).

Components live in `packages/components/src/`, views and hooks in
`packages/kit/src/`, services in `packages/kit-bg/src/` and chain implementations
in `packages/core/src/chains/`. Use PascalCase for component files and
`use...` for hooks. See [platform resolution](../1k-cross-platform/SKILL.md).

## Runtime boundaries

For state, storage, startup and crash analysis, apply the
[runtime and storage rules](../../../CLAUDE.md#runtime-and-storage).
Trace the writer, readers, serialization and initialization order. On mobile
and extension, check both startup orders and whether native resources are
shared. On desktop and web, distinguish process boundaries from JS state.
For persistence changes compare old data with both Realm and IndexedDB schemas.
