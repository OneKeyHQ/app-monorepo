import path from 'path';

import { rspack } from '@rspack/core';

import { LavaMoatRspackPlugin } from '../lavamoat-rspack/index.cjs';

import type { ILavaMoatLockdownOptions } from '../lavamoat-rspack';
import type { RspackOptions } from '@rspack/core';

const REPO_ROOT = path.resolve(__dirname, '../..');

function isTruthyEnv(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

function isFalsyEnv(value: string | undefined): boolean {
  return value === '0' || value === 'false';
}

const DEFAULT_ENABLED_TARGETS = new Set<string>(['web']);

export function isLavaMoatEnabled(target?: string): boolean {
  if (isTruthyEnv(process.env.ONEKEY_LAVAMOAT)) {
    return true;
  }
  if (isFalsyEnv(process.env.ONEKEY_LAVAMOAT)) {
    return false;
  }
  // Roll out production LavaMoat to web first; other targets remain opt-in
  // via ONEKEY_LAVAMOAT=1, and web can still be disabled via ONEKEY_LAVAMOAT=0.
  return target ? DEFAULT_ENABLED_TARGETS.has(target) : false;
}

export function isLavaMoatGeneratePolicyEnabled(): boolean {
  return isTruthyEnv(process.env.ONEKEY_LAVAMOAT_GENERATE_POLICY);
}

export interface IApplyLavaMoatOptions {
  /** Relative target folder under `lavamoat/rspack/`, e.g. `web-embed` or `ext/pages`. */
  target: string;
  /** Explicit workspace directory so `@lavamoat/aa` resolves canonical names consistently regardless of cwd. */
  context?: string;
  /** Enable Rspack native SubresourceIntegrityPlugin for HTML-based web targets. */
  enableSri?: boolean;
  /** Inject SES lockdown into worker-rspack-loader child compilations. */
  lockdownWorkerChildCompilations?: boolean;
  /** Override default SES lockdown options if needed. */
  lockdown?: ILavaMoatLockdownOptions;
  /** Optional custom HtmlWebpackPluginInterop flag. */
  HtmlWebpackPluginInterop?: boolean;
  /** Optional SWC ECMAScript target (e.g. 'es2017') for transpiling the injected SES prelude. */
  swcTarget?: string;
  /** Optional pre-harden static shim files executed between repairIntrinsics() and hardenIntrinsics(). */
  staticShims?: string[];
  /** Split async chunk idmap & policy out of the initial runtime bundle into per-chunk registration callbacks. */
  splitAsyncPolicy?: boolean;
}

export const DEFAULT_LAVAMOAT_LOCKDOWN_OPTIONS: ILavaMoatLockdownOptions = {
  consoleTaming: 'unsafe',
  errorTaming: 'unsafe',
  evalTaming: 'no-eval',
  overrideTaming: 'severe',
  stackFiltering: 'concise',
};

export function applyLavaMoatToRspackConfig(
  config: RspackOptions,
  options: IApplyLavaMoatOptions,
): RspackOptions {
  if (!isLavaMoatEnabled(options.target)) {
    return config;
  }

  const generatePolicy = isLavaMoatGeneratePolicyEnabled();
  const readableResourceIds = isTruthyEnv(
    process.env.ONEKEY_LAVAMOAT_READABLE_IDS,
  );
  const policyLocation = path.join(
    REPO_ROOT,
    'lavamoat',
    'rspack',
    options.target,
  );

  const plugins = [...(config.plugins || [])];
  plugins.push(
    new LavaMoatRspackPlugin({
      generatePolicy,
      generatePolicyOnly: false,
      policyLocation,
      readableResourceIds,
      HtmlWebpackPluginInterop: options.HtmlWebpackPluginInterop ?? false,
      lockdownWorkerChildCompilations:
        options.lockdownWorkerChildCompilations ?? false,
      ...(options.swcTarget ? { swcTarget: options.swcTarget } : {}),
      ...(options.staticShims?.length
        ? { staticShims: options.staticShims }
        : {}),
      ...(options.splitAsyncPolicy ? { splitAsyncPolicy: true } : {}),
      lockdown: {
        ...DEFAULT_LAVAMOAT_LOCKDOWN_OPTIONS,
        ...options.lockdown,
      },
    }),
    // LavaMoat already injects and executes SES repairIntrinsics()/hardenIntrinsics()
    // in the runtime prelude; replace app-side lazy `require('ses')` with a no-op
    // stub so initial bundles do not ship a duplicate ~190 KiB copy of `ses`.
    new rspack.NormalModuleReplacementPlugin(
      /[/\\]security[/\\]sesHarden[/\\]loadSes(?:\.[jt]s)?$/,
      path.resolve(
        REPO_ROOT,
        'packages/shared/src/security/sesHarden/loadSesNoop.ts',
      ),
    ),
  );

  let output = config.output;
  if (options.enableSri) {
    output = {
      ...output,
      crossOriginLoading: 'anonymous',
    };
    plugins.push(
      new rspack.SubresourceIntegrityPlugin({
        hashFuncNames: ['sha384'],
        htmlPlugin: require.resolve('html-webpack-plugin'),
      }),
    );
  }

  return {
    ...config,
    ...(options.context ? { context: options.context } : {}),
    output,
    optimization: {
      ...config.optimization,
      concatenateModules: false,
    },
    plugins,
  };
}
