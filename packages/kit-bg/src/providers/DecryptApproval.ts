import { errorCodes, web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { Semaphore } from 'async-mutex';

import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import type { EDAppConnectionModal } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

// A no also answers the messages the site asks for right after it.
const REFUSAL_DURATION_MS = 5000;

type IDecryptAccount = {
  walletId: string;
  accountId: string;
  networkId: string;
};

type IDecryptRequest<T> = {
  request: IJsBridgeMessagePayload;
  // The page that asks, and what it shows besides the account.
  modal: EDAppConnectionModal;
  params?: Record<string, unknown>;
  // Only the passcode, for requests that give the site nothing decrypted.
  unlockOnly?: boolean;
  // The account the site is connected with. Throws when there is none.
  getAccount: () => Promise<IDecryptAccount>;
  action: (account: IDecryptAccount) => Promise<T>;
};

type IDecryptAnswer = {
  accountId: string;
  // False after a page that asked only for the passcode.
  hasAgreed: boolean;
};

/**
 * Decrypts for a site after the user agreed to it, either for one message or
 * for the account as long as the site stays connected.
 */
export class DecryptApproval {
  constructor(
    private readonly backgroundApi: IBackgroundApi,
    // Given when the messages have to be decrypted one after the other.
    private readonly decryptMutex?: Semaphore,
  ) {}

  // One question at a time: its answer can cover the messages waiting behind it.
  private questionMutex = new Semaphore(1);

  // What waits for the answer on the page that is opened here.
  private openPageKeys: string[] = [];

  private refusedAt: Partial<Record<string, number>> = {};

  async run<T>(decryptRequest: IDecryptRequest<T>): Promise<T> {
    const receivedAt = Date.now();
    let answer: IDecryptAnswer | undefined;
    for (;;) {
      const result = await this.decryptIfAllowed(
        decryptRequest,
        receivedAt,
        answer,
      );
      if (result) {
        return result.data;
      }
      answer = await this.questionMutex.runExclusive(() =>
        this.ask(decryptRequest, receivedAt),
      );
    }
  }

  private async decryptIfAllowed<T>(
    decryptRequest: IDecryptRequest<T>,
    receivedAt: number,
    answer: IDecryptAnswer | undefined,
  ): Promise<{ data: T } | undefined> {
    // Checked at the turn of the message, as the site may have been disconnected
    // or the app locked while it waited. A page that was answered has asked for
    // the passcode already. Its answer counts only for the account it showed.
    const decryptInTurn = async () => {
      const account = await decryptRequest.getAccount();
      const isAnswered = answer?.accountId === account.accountId;
      if (!isAnswered) {
        const pageKey = this.getPageKey(decryptRequest, account);
        this.checkRefusal(pageKey, receivedAt);
        if (this.openPageKeys.includes(pageKey)) {
          return undefined;
        }
      }
      const isAllowed =
        (isAnswered && answer?.hasAgreed) ||
        (await this.isAllowed(decryptRequest, account));
      return isAllowed && (isAnswered || (await this.isUnlocked(account)))
        ? { data: await decryptRequest.action(account) }
        : undefined;
    };
    return this.decryptMutex
      ? this.decryptMutex.runExclusive(decryptInTurn)
      : decryptInTurn();
  }

  // Returns nothing when the answer to another message was enough.
  private async ask<T>(
    decryptRequest: IDecryptRequest<T>,
    receivedAt: number,
  ): Promise<IDecryptAnswer | undefined> {
    const { request, modal, params, getAccount } = decryptRequest;
    const origin = request.origin ?? '';
    const account = await getAccount();
    const pageKey = this.getPageKey(decryptRequest, account);
    this.checkRefusal(pageKey, receivedAt);
    const isAllowed = await this.isAllowed(decryptRequest, account);
    if (isAllowed && (await this.isUnlocked(account))) {
      return undefined;
    }
    // The answer on a page counts for all requests of its kind. A no also ends
    // the permission, so messages wait for the other kind of page as well.
    this.openPageKeys = [pageKey, this.getPageKey({ request }, account)];
    try {
      const answer = (await this.backgroundApi.serviceDApp.openModal({
        request,
        screens: [EModalRoutes.DAppConnectionModal, modal],
        params: { ...params, ...account, unlockOnly: isAllowed },
        fullScreen: true,
      })) as { dontAskAgain: boolean };
      if (!isAllowed && answer.dontAskAgain) {
        await this.backgroundApi.simpleDb.dappConnection.allowDecrypt({
          origin,
          accountId: account.accountId,
        });
      }
      return { accountId: account.accountId, hasAgreed: !isAllowed };
    } catch (error) {
      if (
        (error as { code?: number }).code ===
        errorCodes.provider.userRejectedRequest
      ) {
        this.refusedAt[pageKey] = Date.now();
        // A no also ends an earlier yes. While the app is locked, there was
        // only the passcode to refuse.
        if (isAllowed && !(await this.backgroundApi.serviceApp.isAppLocked())) {
          await this.backgroundApi.simpleDb.dappConnection.disallowDecrypt({
            origin,
            accountId: account.accountId,
          });
        }
      }
      throw error;
    } finally {
      this.openPageKeys = [];
    }
  }

  // An answer counts for one account of a site. Requests that need only the
  // passcode have their own pages.
  private getPageKey(
    {
      request,
      unlockOnly = false,
    }: Pick<IDecryptRequest<unknown>, 'request' | 'unlockOnly'>,
    { accountId }: IDecryptAccount,
  ) {
    return [request.origin, accountId, unlockOnly].join(' ');
  }

  private checkRefusal(pageKey: string, receivedAt: number) {
    if (receivedAt < (this.refusedAt[pageKey] ?? 0) + REFUSAL_DURATION_MS) {
      throw web3Errors.provider.userRejectedRequest();
    }
  }

  private async isAllowed<T>(
    { request, unlockOnly }: IDecryptRequest<T>,
    { accountId }: IDecryptAccount,
  ) {
    return (
      unlockOnly ||
      this.backgroundApi.simpleDb.dappConnection.isDecryptAllowed({
        origin: request.origin ?? '',
        accountId,
      })
    );
  }

  private async isUnlocked({ accountId }: IDecryptAccount) {
    // A hardware wallet needs no passcode, and there may be none.
    if (accountUtils.isHwAccount({ accountId })) {
      return !(await this.backgroundApi.serviceApp.isAppLocked());
    }
    return Boolean(
      await this.backgroundApi.servicePassword.getCachedPassword(),
    );
  }
}
