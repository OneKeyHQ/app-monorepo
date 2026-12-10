import type { Compiler } from '@rspack/core';

export interface ILavaMoatLockdownOptions {
  consoleTaming?: 'safe' | 'unsafe';
  errorTaming?: 'safe' | 'unsafe' | 'unsafe-debug';
  errorTrapping?: 'platform' | 'exit' | 'abort' | 'report' | 'none';
  evalTaming?: 'no-eval' | 'unsafe-eval' | 'safe-eval';
  overrideTaming?: 'moderate' | 'min' | 'severe';
  stackFiltering?: 'concise' | 'verbose';
  domainTaming?: 'safe' | 'unsafe';
  unhandledRejectionTrapping?: 'report' | 'none';
  [key: string]: unknown;
}

export interface ILavaMoatRspackMetrics {
  canonicalNameMapMs: number;
  analyzeModulesMs: number;
  policyMs: number;
  runtimeInjectMs: number;
  wrapAssets: {
    totalMs: number;
    parsedAssetsCount: number;
    parserUsage: Record<string, number>;
    totalParseMs: number;
    totalRewriteMs: number;
    wrappedCount: number;
    expectedCount: number;
    totalAsyncModulesWrapped: number;
    skippedStats: {
      excluded: number;
      nonJs: number;
      unenforceable: number;
      context: number;
    };
  };
  sesInjectMs: number;
  runtimeJsFiles: string[];
}

export interface ILavaMoatRspackPluginOptions {
  generatePolicy?: boolean;
  generatePolicyOnly?: boolean;
  emitPolicySnapshot?: boolean;
  diagnosticsVerbosity?: number;
  lockdown?: ILavaMoatLockdownOptions;
  policyLocation?: string;
  readableResourceIds?: boolean;
  HtmlWebpackPluginInterop?: boolean;
  staticShims?: string[];
  swcTarget?: string;
  isBuiltin?: (specifier: string) => boolean;
  lockdownWorkerChildCompilations?: boolean;
  onMetrics?: (metrics: ILavaMoatRspackMetrics) => void;
}

export declare class LavaMoatRspackPlugin {
  constructor(options?: ILavaMoatRspackPluginOptions);
  apply(compiler: Compiler): void;
}

export declare const LAVAMOAT_RSPACK_PLUGIN_NAME: string;
