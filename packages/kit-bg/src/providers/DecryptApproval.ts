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

  private refusedAt: Partial<Record<string, number>> = {};

  async run<T>(decryptRequest: IDecryptRequest<T>): Promise<T> {
    const receivedAt = Date.now();
    for (;;) {
      // Checked for each message at its turn, as the site may have been
      // disconnected or the app locked while it waited.
      const result = await this.runInTurn(async () => {
        const account = await decryptRequest.getAccount();
        return (await this.isAllowed(decryptRequest, account)) &&
          (await this.isUnlocked(account))
          ? { data: await decryptRequest.action(account) }
          : undefined;
      });
      if (result) {
        return result.data;
      }
      const approvedAccount = await this.questionMutex.runExclusive(() =>
        this.ask(decryptRequest, receivedAt),
      );
      if (approvedAccount) {
        return this.runInTurn(() => decryptRequest.action(approvedAccount));
      }
    }
  }

  private runInTurn<T>(task: () => Promise<T>): Promise<T> {
    return this.decryptMutex ? this.decryptMutex.runExclusive(task) : task();
  }

  // Returns the account to go on with after the page, or nothing when the
  // permission has changed and has to be looked at again.
  private async ask<T>(
    decryptRequest: IDecryptRequest<T>,
    receivedAt: number,
  ): Promise<IDecryptAccount | undefined> {
    const { request, modal, params, getAccount } = decryptRequest;
    const origin = request.origin ?? '';
    const account = await getAccount();
    const isAllowed = await this.isAllowed(decryptRequest, account);
    if (isAllowed && (await this.isUnlocked(account))) {
      return undefined;
    }
    if (receivedAt < (this.refusedAt[origin] ?? 0) + REFUSAL_DURATION_MS) {
      throw web3Errors.provider.userRejectedRequest();
    }
    try {
      const answer = (await this.backgroundApi.serviceDApp.openModal({
        request,
        screens: [EModalRoutes.DAppConnectionModal, modal],
        params: { ...params, ...account, unlockOnly: isAllowed },
        fullScreen: true,
      })) as { dontAskAgain: boolean };
      if (isAllowed) {
        // The site may have been disconnected while the passcode was missing.
        const current = await getAccount();
        return (await this.isAllowed(decryptRequest, current))
          ? current
          : undefined;
      }
      if (answer.dontAskAgain) {
        await this.backgroundApi.simpleDb.dappConnection.allowDecrypt({
          origin,
          accountId: account.accountId,
        });
      }
      return account;
    } catch (error) {
      if (
        (error as { code?: number }).code ===
        errorCodes.provider.userRejectedRequest
      ) {
        this.refusedAt[origin] = Date.now();
      }
      throw error;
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
