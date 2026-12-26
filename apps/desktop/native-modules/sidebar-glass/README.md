# sidebar-glass

Draws macOS 27's Liquid Glass under the main window, where the page leaves its
sidebar clear. Before macOS 27, on Windows and Linux, and when the module is
missing, the window stays solid and the sidebar has a color of its own.

```bash
yarn workspace @onekeyhq/desktop build:sidebar-glass
```

builds `build/sidebar_glass.node` for arm64 and x86_64. Packaging for macOS does
this first (`build:electron:mac`, `build:electron:mas`). It uses Node-API, so it
does not have to be rebuilt when Electron is updated.
