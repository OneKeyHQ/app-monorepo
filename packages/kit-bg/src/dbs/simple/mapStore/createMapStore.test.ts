import fs from 'node:fs';
import path from 'node:path';

import 'fake-indexeddb/auto';

import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { createMapStore as createIndexedMapStore } from './createMapStore';
import { createMapStore as createNativeMapStore } from './createMapStore.native';
import { KNOWN_MAP_STORE_NAMESPACES } from './types';

import type { IKnownMapStoreNamespace } from './types';

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (
      /\.[cm]?[jt]sx?$/.test(entry.name) &&
      !entry.name.includes('.test.') &&
      !entry.name.includes('.spec.')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('createMapStore (IndexedDB backend)', () => {
  const store = createIndexedMapStore<{ enabled: boolean; count: number }>({
    namespace: 'test-indexed-prefs' as IKnownMapStoreNamespace,
  });

  beforeEach(async () => {
    await store.clear();
  });

  it('supports get/set/delete/keys/entries/clear and enforces maxValueBytes', async () => {
    expect(await store.get('k1')).toBeUndefined();

    await store.set('k1', { enabled: true, count: 1 });
    await store.set('k2', { enabled: false, count: 2 });

    expect(await store.get('k1')).toEqual({ enabled: true, count: 1 });
    expect((await store.keys()).toSorted()).toEqual(['k1', 'k2']);
    expect(await store.entries()).toHaveLength(2);

    await store.delete('k1');
    expect(await store.get('k1')).toBeUndefined();
    expect(await store.keys()).toEqual(['k2']);

    const cappedStore = createIndexedMapStore<string>({
      namespace: 'test-indexed-capped' as IKnownMapStoreNamespace,
      maxValueBytes: 16,
    });
    await expect(cappedStore.set('big', 'x'.repeat(32))).rejects.toThrow(
      /exceeds 16 bytes/,
    );
  });

  it('drops writes while snapshot writes are suspended during App Reset, while keeping clear available', async () => {
    await store.set('existing', { enabled: true, count: 1 });
    resetUtils.suspendSnapshotWrites();
    try {
      await store.clear();
      await store.set('late', { enabled: true, count: 9 });
    } finally {
      resetUtils.endResetting();
    }
    expect(await store.get('existing')).toBeUndefined();
    expect(await store.get('late')).toBeUndefined();
  });
});

describe('createMapStore.native (isolated MMKV backend)', () => {
  const store = createNativeMapStore<{ flag: boolean }>({
    namespace: 'test-native-prefs' as IKnownMapStoreNamespace,
  });

  beforeEach(async () => {
    await store.clear();
  });

  it('stores isolated KV entries, skips identical writes, and enforces maxValueBytes', async () => {
    expect(await store.get('a')).toBeUndefined();

    await store.set('a', { flag: true });
    await store.set('a', { flag: true });
    await store.set('b', { flag: false });

    expect(await store.get('a')).toEqual({ flag: true });
    expect((await store.keys()).toSorted()).toEqual(['a', 'b']);
    expect(await store.entries()).toHaveLength(2);

    await store.delete('a');
    await store.delete('a');
    expect(await store.get('a')).toBeUndefined();

    const cappedStore = createNativeMapStore<string>({
      namespace: 'test-native-capped' as IKnownMapStoreNamespace,
      maxValueBytes: 16,
    });
    await expect(cappedStore.set('big', 'x'.repeat(32))).rejects.toThrow(
      /exceeds 16 bytes/,
    );
  });

  it('drops native writes while snapshot writes are suspended during App Reset, while keeping clear available', async () => {
    await store.set('existing', { flag: true });
    resetUtils.suspendSnapshotWrites();
    try {
      await store.clear();
      await store.set('late', { flag: true });
    } finally {
      resetUtils.endResetting();
    }
    expect(await store.get('existing')).toBeUndefined();
    expect(await store.get('late')).toBeUndefined();
  });
});

describe('KNOWN_MAP_STORE_NAMESPACES registry sync', () => {
  it('matches every production createMapStore namespace in kit-bg', () => {
    const kitBgSrcDir = path.resolve(__dirname, '../../../..');
    const discovered = new Set<string>();
    const callPattern =
      /\bcreateMapStore(?:<[^>]*>)?\s*\(\s*\{[\s\S]*?\bnamespace\s*:\s*(['"])([^'"]+)\1/g;

    for (const filePath of collectSourceFiles(kitBgSrcDir)) {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const match of content.matchAll(callPattern)) {
        discovered.add(match[2]);
      }
    }

    expect([...discovered].toSorted()).toEqual(
      [...KNOWN_MAP_STORE_NAMESPACES].toSorted(),
    );
  });
});
