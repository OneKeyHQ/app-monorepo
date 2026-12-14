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
  splitAsyncPolicy?: boolean;
  isBuiltin?: (specifier: string) => boolean;
  lockdownWorkerChildCompilations?: boolean;
  onMetrics?: (metrics: ILavaMoatRspackMetrics) => void;
}

export declare class LavaMoatRspackPlugin {
  constructor(options: ILavaMoatRspackPluginOptions);
  apply(compiler: Compiler): void;
}

export declare const LAVAMOAT_RSPACK_PLUGIN_NAME: string;

export type TLavaMoatGlobalAccess = boolean | 'read' | 'write';

export interface ILavaMoatPolicyResource {
  globals?: Record<string, TLavaMoatGlobalAccess>;
  packages?: Record<string, boolean>;
  builtin?: Record<string, boolean>;
  native?: boolean;
  env?: string;
  meta?: Record<string, unknown>;
}

export interface ILavaMoatPolicy {
  resources: Record<string, ILavaMoatPolicyResource>;
}

export interface ILavaMoatPolicyValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ILavaMoatPolicyBooleanDiff {
  added: string[];
  removed: string[];
}

export interface ILavaMoatPolicyGlobalsDiff {
  added: Record<string, TLavaMoatGlobalAccess>;
  removed: Record<string, TLavaMoatGlobalAccess>;
  changed: Record<
    string,
    { before: TLavaMoatGlobalAccess; after: TLavaMoatGlobalAccess }
  >;
}

export interface ILavaMoatPolicyResourceDiff {
  globals?: ILavaMoatPolicyGlobalsDiff;
  packages?: ILavaMoatPolicyBooleanDiff;
  builtin?: ILavaMoatPolicyBooleanDiff;
  native?: { before: boolean; after: boolean };
}

export interface ILavaMoatPolicyDiffResult {
  addedResources: string[];
  removedResources: string[];
  changedResources: Record<string, ILavaMoatPolicyResourceDiff>;
  hasChanges: boolean;
  hasPrivilegeEscalation: boolean;
}

export declare function normalizeRspackPolicy(
  policy: ILavaMoatPolicy | Record<string, unknown>,
): ILavaMoatPolicy;

export declare function stringifyRspackPolicy(
  policy: ILavaMoatPolicy | Record<string, unknown>,
): string;

export declare function validateRspackPolicy(
  policy: unknown,
): ILavaMoatPolicyValidationResult;

export declare function diffRspackPolicies(
  basePolicy: ILavaMoatPolicy | Record<string, unknown>,
  nextPolicy: ILavaMoatPolicy | Record<string, unknown>,
): ILavaMoatPolicyDiffResult;
