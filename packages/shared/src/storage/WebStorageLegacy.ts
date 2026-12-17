/* eslint-disable  @typescript-eslint/no-unused-vars */
import localforage from 'localforage';

import appGlobals from '../appGlobals';
import { reportDesktopIndexedDbFault } from '../IndexedDBPromised/desktopIndexedDbFaults';

import type {
  AsyncStorageStatic,
  IAsyncStorageCallback as Callback,
  IAsyncStorageCallbackWithResult as CallbackWithResult,
  IAsyncStorageKeyValuePair as KeyValuePair,
  IAsyncStorageMultiCallback as MultiCallback,
  IAsyncStorageMultiGetCallback as MultiGetCallback,
} from './appStorageTypes';

localforage.config({
  name: 'OneKeyStorage',
});

if (process.env.NODE_ENV !== 'production') {
  appGlobals.$$localforage = localforage;
}
class WebStorageLegacy implements AsyncStorageStatic {
  isMigrated = false;

  constructor(strictIndexedDb = false) {
    this.localforage = strictIndexedDb
      ? localforage.createInstance({
          name: 'OneKeyStorage',
          driver: localforage.INDEXEDDB,
        })
      : localforage;
  }

  localforage: typeof localforage;

  private async read<T>(operation: () => Promise<T>): Promise<T> {
    try {
      if (this.localforage !== localforage) await this.localforage.ready();
    } catch (error) {
      reportDesktopIndexedDbFault('OneKeyStorage', 'open', error);
      throw error;
    }
    try {
      return await operation();
    } catch (error) {
      reportDesktopIndexedDbFault(
        'OneKeyStorage',
        'read',
        error,
        'keyvaluepairs',
      );
      throw error;
    }
  }

  isIndexedDB() {
    return this.localforage.driver() === localforage.INDEXEDDB;
  }

  async clear(callback: Callback | undefined): Promise<void> {
    await this.localforage.clear();
    return Promise.resolve(undefined);
  }

  async getAllKeys(
    callback: CallbackWithResult<readonly string[]> | undefined,
  ): Promise<readonly string[]> {
    return this.read(() => this.localforage.keys());
  }

  async getItem(
    key: string,
    callback: CallbackWithResult<string> | undefined,
  ): Promise<string | null> {
    const result =
      (await this.read(() =>
        this.localforage.getItem<string>(key, callback),
      )) ?? null;
    return result;
  }

  async setItem(
    key: string,
    value: string,
    callback: Callback | undefined,
  ): Promise<void> {
    await this.localforage.setItem(key, value, callback);
    return Promise.resolve(undefined);
  }

  async removeItem(key: string, callback: Callback | undefined): Promise<void> {
    await this.localforage.removeItem(key, callback);
    return Promise.resolve(undefined);
  }

  // ----------------------------------------------

  async flushGetRequests(): Promise<void> {
    // localforage.flush
  }

  async mergeItem(
    key: string,
    value: string,
    callback: Callback | undefined,
  ): Promise<void> {
    // localforage.merge

    return this.setItem(key, value, callback);
  }

  async multiGet(
    keys: readonly string[],
    callback: MultiGetCallback | undefined,
  ): Promise<readonly KeyValuePair[]> {
    // localforage.get

    const list = keys.map(async (key) => {
      const value = await this.getItem(key, undefined);
      const pair: KeyValuePair = [key, value ?? null];
      return pair;
    });
    return Promise.all(list);
  }

  async multiMerge(
    keyValuePairs: readonly (readonly [string, string])[],
    callback: MultiCallback | undefined,
  ): Promise<void> {
    const list = keyValuePairs.map((pair) =>
      this.mergeItem(pair[0], pair[1], undefined),
    );
    await Promise.all(list);
    return Promise.resolve(undefined);
  }

  async multiRemove(
    keys: readonly string[],
    callback: MultiCallback | undefined,
  ): Promise<void> {
    const list = keys.map((key) => this.removeItem(key, undefined));
    await Promise.all(list);
    return Promise.resolve(undefined);
  }

  async multiSet(
    keyValuePairs: readonly (readonly [string, string])[],
    callback: MultiCallback | undefined,
  ): Promise<void> {
    const list = keyValuePairs.map((pair) =>
      this.setItem(pair[0], pair[1], undefined),
    );
    await Promise.all(list);
    return Promise.resolve(undefined);
  }
}

export default WebStorageLegacy;
