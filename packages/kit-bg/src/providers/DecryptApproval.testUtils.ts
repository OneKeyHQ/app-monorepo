import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';

import type { IConnectionAccountInfo } from '@onekeyhq/shared/types/dappConnection';

import { SimpleDbEntityDappConnection } from '../dbs/simple/entity/SimpleDbEntityDappConnection';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

export type IQuestionPage = {
  origin?: string;
  screens: string[];
  params: Record<string, unknown>;
  answer: (value: unknown) => void;
  fail: (error: unknown) => void;
};

export type ITrackedRequest = {
  data?: string;
  code?: number;
  message?: string;
};

// Everything here runs on microtasks, so one turn of the event loop is enough.
export const settle = () => new Promise((resolve) => setImmediate(resolve));

// Shows at any time what a request has returned so far.
export function track(request: Promise<string>): ITrackedRequest {
  const result: ITrackedRequest = {};
  request.then(
    (data) => {
      result.data = data;
    },
    (error: { code?: number; message: string }) => {
      result.code = error.code;
      result.message = error.message;
    },
  );
  return result;
}

// Sites with connections in the real storage entity, and an app whose pages
// are answered by the test.
export function setupSites(scope: 'nostr' | 'cosmos') {
  let now = 1_700_000_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);

  const values = new Map<string, unknown>();
  const connections = new SimpleDbEntityDappConnection({
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: unknown) => void values.set(key, value),
    removeItem: async (key: string) => void values.delete(key),
  } as never);

  const app = { password: 'cached' as string | undefined, isLocked: false };
  const pages: IQuestionPage[] = [];

  return {
    app,
    pages,
    backgroundApi: {
      simpleDb: { dappConnection: connections },
      serviceApp: { isAppLocked: async () => app.isLocked },
      servicePassword: { getCachedPassword: async () => app.password },
      serviceDApp: {
        dAppGetConnectedAccountsInfo: async ({
          origin,
        }: IJsBridgeMessagePayload) => {
          const accountsInfo =
            await connections.findAccountsInfoByOriginAndScope(
              origin ?? '',
              'injectedProvider',
              scope,
            );
          return accountsInfo?.length
            ? accountsInfo.map((accountInfo) => ({
                account: {
                  id: accountInfo.accountId,
                  address: accountInfo.address,
                  pub: '01'.repeat(32),
                },
                accountInfo,
              }))
            : null;
        },
        openModal: ({
          request,
          screens,
          params,
        }: {
          request: IJsBridgeMessagePayload;
          screens: string[];
          params: Record<string, unknown>;
        }) =>
          new Promise((resolve, reject) => {
            pages.push({
              origin: request.origin,
              screens,
              params,
              answer: resolve,
              fail: reject,
            });
          }),
      },
    },
    connect: (origin: string, account: IConnectionAccountInfo) =>
      connections.upsertConnection({
        origin,
        accountsInfo: [account],
        storageType: 'injectedProvider',
        replaceExistAccount: false,
      }),
    disconnect: (origin: string) =>
      connections.deleteConnection(origin, 'injectedProvider'),
    yes: async (page: IQuestionPage, dontAskAgain = true) => {
      page.answer({ dontAskAgain });
      await settle();
    },
    no: async (page: IQuestionPage) => {
      page.fail(web3Errors.provider.userRejectedRequest());
      await settle();
    },
    lock: () => {
      app.password = undefined;
      app.isLocked = true;
    },
    // The user enters the passcode, and the page goes on by itself.
    unlock: async (page: IQuestionPage) => {
      app.password = 'cached';
      app.isLocked = false;
      page.answer({ dontAskAgain: true });
      await settle();
    },
    wait: (ms: number) => {
      now += ms;
    },
  };
}
