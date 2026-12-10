import path from 'path';

import { rspack } from '@rspack/core';

import { LavaMoatRspackPlugin } from '../lavamoat-rspack';

import type { ILavaMoatLockdownOptions } from '../lavamoat-rspack';
import type { RspackOptions } from '@rspack/core';

const REPO_ROOT = path.resolve(__dirname, '../..');

function isTruthyEnv(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

function isFalsyEnv(value: string | undefined): boolean {
  return value === '0' || value === 'false';
}

export function isLavaMoatEnabled(): boolean {
  // Enabled by default on all Rspack production builds; set ONEKEY_LAVAMOAT=0
  // as an emergency kill-switch.
  return !isFalsyEnv(process.env.ONEKEY_LAVAMOAT);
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
  if (!isLavaMoatEnabled()) {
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
      lockdown: {
        ...DEFAULT_LAVAMOAT_LOCKDOWN_OPTIONS,
        ...options.lockdown,
      },
    }),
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
