// The Storybook of the desktop app's own components (packages/components/src/desktop, and the parts of the frame, the
// browser, the search and the lock screen that need no wallet). It is apart from ../../.storybook, whose components are the
// ones all platforms share: these only run in a browser, and share names with those. It builds the same way; what differs is
// below.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import base from '../../.storybook/main';

import { fillManifest } from './manifest';

import type { IManifests } from './manifest';
import type { StorybookConfig } from '@storybook/react-native-web-vite';
import type { DepOptimizationOptions, Plugin } from 'vite';

type IEsbuildPlugin = NonNullable<
  NonNullable<DepOptimizationOptions['esbuildOptions']>['plugins']
>[number];

const HERE = path.dirname(fileURLToPath(import.meta.url));

// The kit's parts ask the wallet's background for a few things: here it is a stand-in that knows the app's networks.
const BACKGROUND = path.join(HERE, 'background.ts');

// What some packages bring that no browser can load, each as the module it amounts to here. react-native-svg asks for its
// native sound module in a branch for phones; expo-modules-core imports types as if they were values.
const EMPTY = '\0onekey-desktop-empty';
const isEmpty = (id: string, importer = '') =>
  (/fabric\/NativeSvgSoundModule(\.js)?$/.test(id) &&
    importer.includes('react-native-svg')) ||
  (/ts-declarations\/global(\.js)?$/.test(id) &&
    importer.includes('expo-modules-core'));

const standIns: Plugin = {
  name: 'onekey-desktop-stand-ins',
  enforce: 'pre',
  async resolveId(id, importer) {
    if (id.endsWith('background/instance/backgroundApiProxy'))
      return BACKGROUND;
    // The app's own bundler makes a worker of a file with this name; Vite is told so.
    if (id.endsWith('.worker.js')) {
      const file = await this.resolve(id, importer, { skipSelf: true });
      return file && `${file.id}?worker`;
    }
    return isEmpty(id, importer) ? EMPTY : null;
  },
  load: (id) => (id === EMPTY ? 'export default null;' : null),
};

const standInsEsbuild: IEsbuildPlugin[] = [
  {
    name: 'onekey-desktop-stand-ins',
    setup(build) {
      build.onResolve(
        { filter: /NativeSvgSoundModule|ts-declarations\/global/ },
        ({ path: id, importer }) =>
          isEmpty(id, importer) ? { path: id, namespace: 'empty' } : undefined,
      );
      build.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({
        contents: 'export default null;',
        loader: 'js',
      }));
    },
  },
];

// The repo's tsconfig extends one of Expo's by a name that TypeScript finds and Vite does not: the fields it would read.
const tsconfigRaw = JSON.stringify({
  compilerOptions: {
    experimentalDecorators: true,
    target: 'es2020',
    useDefineForClassFields: true,
  },
});

// Storybook has `global` read as `window`, which the app's workers have not.
const globalInWorkers: Plugin = {
  name: 'onekey-desktop-global',
  enforce: 'post',
  config: () => ({ define: { global: 'globalThis' } }),
};

const config: StorybookConfig & {
  // Storybook runs it as any preset's; its types leave it out here.
  experimental_manifests: (known: IManifests) => Promise<IManifests>;
} = {
  ...base,
  stories: ['../**/*.stories.tsx'],
  // oxlint-disable-next-line typescript/no-misused-spread -- an object there, though its type allows a function
  core: { ...base.core, disableWhatsNewNotifications: true },
  // What an agent reads through /mcp: each component, its props, when to use it, and its stories.
  features: {
    // oxlint-disable-next-line typescript/no-misused-spread -- as above
    ...base.features,
    componentsManifest: true,
    // Nothing in the list but the components.
    changeDetection: false,
    menuOnboardingChecklist: false,
    sidebarOnboardingChecklist: false,
  },
  experimental_manifests: (known: IManifests) =>
    Promise.resolve(fillManifest(known)),
  async viteFinal(viteConfig, options) {
    const made = (await base.viteFinal?.(viteConfig, options)) ?? viteConfig;
    const { mergeConfig } = await import('vite');
    return mergeConfig(made, {
      plugins: [standIns, globalInWorkers],
      esbuild: { tsconfigRaw },
      resolve: {
        alias: [
          // React Native no longer has it, and react-native-svg still asks for it.
          {
            find: /^@react-native\/assets-registry\/registry$/,
            replacement: 'react-native-web/dist/modules/AssetRegistry',
          },
        ],
      },
      optimizeDeps: {
        // Its table of icons is the app's, which only Vite's own resolving finds.
        exclude: ['@onekeyfe/react-native-image'],
        esbuildOptions: { plugins: standInsEsbuild, tsconfigRaw },
      },
    });
  },
};

export default config;
