# Local Renaiss checkout

## Hosts and ports

| Service | Local address used by the app | Upstream address |
| --- | --- | --- |
| Renaiss testnet (BNB chain ID 97) | `http://127.0.0.1:18473/testnet/v2` | `https://dev-api.renaiss.xyz:443/v2` |
| Renaiss mainnet (BNB chain ID 56) | `http://127.0.0.1:18473/mainnet/v2` | `https://api.renaiss.xyz:443/v2` |
| Metro (native JS bundle, default port) | `http://127.0.0.1:8081` | — |

Run `node development/scripts/renaiss/proxy.mjs` from the repository root with Node 24. Both networks use the same proxy process. It listens on the Mac's loopback interface. The iOS Simulator can use this address directly. For Android, run `adb reverse tcp:18473 tcp:18473`. On a physical iPhone, loopback points to the phone itself.

Check the testnet card catalog with a read-only request:

```sh
curl -fsS -H 'x-onekey-renaiss: local' \
  'http://127.0.0.1:18473/testnet/v2/gacha/packs?limit=1&offset=0'
```

Use `/mainnet/v2` for the corresponding mainnet read. Check Metro separately with `curl -fsS http://127.0.0.1:8081/status`.

## Credentials and wallet setup

The proxy reads credentials at startup from `~/.config/renaiss/onekey-gacha-local-testnet.env` and `~/.config/renaiss/onekey-gacha-local-mainnet.env`. Each file contains the matching Portal's `RENAISS_BUILDER_API_KEY` and full `RENAISS_BUILDER_CODE`. Give the files owner-only permissions. Public catalog reads also work without credentials.

In Developer Settings, leave **Renaiss Mainnet** off for BNB Smart Chain Testnet (97), or turn it on for BNB Smart Chain (56). Select the account on the wallet home screen, then open **Discovery → Gacha**. The collection, purchase and buyback flows use its EVM address and the Renaiss network selected in Developer Settings. A purchase requires that network's USDT and, for an initial token approval, BNB for gas. If the remaining allowance is insufficient, the wallet requests approval for the selected quantity at the displayed unit price. Each order still requires a signature for its exact cost.

If the app disconnects after signing, select the original pack and quantity with the same wallet and network to resume. The local proxy saves pending operations across restarts under `~/.config/renaiss/pending/`. If a buyback submission loses its response before a request ID is available, check wallet activity or contact Renaiss to establish the outcome.

## Renaiss endpoints used by the app

All 13 upstream endpoints are listed below. Each local request carries `x-onekey-renaiss: local`. POST bodies use `Content-Type: application/json`. Replace URL placeholders with values from the selected network and advance `offset` for subsequent pages.

Card details uses an anonymous upstream GET. The four public pack reads include `x-builder-api-key` when configured. For the other eight endpoints it requires both credentials locally and sends the key in the upstream header. The builder code is checked against the pull preparation response before signing. None of the three POST bodies takes a standalone builder code.

### 1. List packs

When the pack selector opens, page through `cardPacks` using `pagination.hasMore`. Keep active packs, sort by price, and show up to three on testnet.

**GET** · Public catalog

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/packs?limit=50&offset=0` | `https://dev-api.renaiss.xyz:443/v2/gacha/packs?limit=50&offset=0` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/packs?limit=50&offset=0` | `https://api.renaiss.xyz:443/v2/gacha/packs?limit=50&offset=0` |

### 2. Pack details

Use `slug` from the pack list. The overview reads `cardPack.tiers`, `buybackConfig` and expected value to display pack statistics.

**GET** · Public catalog

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/packs/{slug}` | `https://dev-api.renaiss.xyz:443/v2/gacha/packs/{slug}` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/packs/{slug}` | `https://api.renaiss.xyz:443/v2/gacha/packs/{slug}` |

### 3. Pack contents

The card pool loads 12 cards at a time. Omit `tier` when unfiltered. Use `collectibles` and `pagination.total` to render and paginate the grid.

**GET** · Public catalog

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/packs/{slug}/content?limit=12&offset=0&tier={tier}` | `https://dev-api.renaiss.xyz:443/v2/gacha/packs/{slug}/content?limit=12&offset=0&tier={tier}` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/packs/{slug}/content?limit=12&offset=0&tier={tier}` | `https://api.renaiss.xyz:443/v2/gacha/packs/{slug}/content?limit=12&offset=0&tier={tier}` |

### 4. Pack pull history

The pack history tab loads 12 records at a time. While `pagination.hasMore` is true, scrolling to the bottom requests the next page using the number of loaded records as `offset`.

**GET** · Public catalog

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/packs/{slug}/pull-history?limit=12&offset=0` | `https://dev-api.renaiss.xyz:443/v2/gacha/packs/{slug}/pull-history?limit=12&offset=0` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/packs/{slug}/pull-history?limit=12&offset=0` | `https://api.renaiss.xyz:443/v2/gacha/packs/{slug}/pull-history?limit=12&offset=0` |

### 5. Card details

Pass the card’s decimal token ID. The details view and opening artwork prefetch use `collectible.frontImageUrl`, `backImageUrl` and `attributes`. Cached details can satisfy repeat reads.

**GET** · Public catalog

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/marketplace/collectibles/{tokenId}` | `https://dev-api.renaiss.xyz:443/v2/marketplace/collectibles/{tokenId}` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/marketplace/collectibles/{tokenId}` | `https://api.renaiss.xyz:443/v2/marketplace/collectibles/{tokenId}` |

### 6. Prepare a pull

The app checks the USDT allowance against `approval.requiredAmount`. It uses the validated quote directly when the allowance covers the order and the quote has more than 30 seconds left. After an on-chain approval or near expiry, it requests and validates a fresh quote before signing. The proxy checks `unsignedPullPayload.builderCode` and `permit2TypedData.message.witness.builder` against the configured code and returns HTTP 409 on a mismatch.

**POST** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/pull/prepare` | `https://dev-api.renaiss.xyz:443/v2/gacha/pull/prepare` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/pull/prepare` | `https://api.renaiss.xyz:443/v2/gacha/pull/prepare` |

JSON body template

```json
{
  "packId": "{pack UUID}",
  "quantity": 1,
  "buyerWalletAddress": "{address}"
}
```

To try prepare locally, substitute a testnet pack UUID and wallet address:

```sh
curl -fsS 'http://127.0.0.1:18473/testnet/v2/gacha/pull/prepare' \
  -H 'x-onekey-renaiss: local' \
  -H 'Content-Type: application/json' \
  -d '{"packId":"<pack.id>","quantity":1,"buyerWalletAddress":"<wallet address>"}'
```

### 7. Submit a signed pull

After the wallet signs the validated prepare response, submit its pack ID, price, quantity, nonce and deadline with the buyer and signature. The response supplies `requestId`. `numOfTokens` and `deadline` are JSON numbers. `amountPerToken` and `nonce` are decimal strings.

**POST** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/pull/request` | `https://dev-api.renaiss.xyz:443/v2/gacha/pull/request` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/pull/request` | `https://api.renaiss.xyz:443/v2/gacha/pull/request` |

JSON body template (replace `0` with the exact `deadline` from prepare)

```json
{
  "packId": "{pack UUID}",
  "amountPerToken": "{price in base units}",
  "numOfTokens": 1,
  "nonce": "{nonce}",
  "deadline": 0,
  "buyerWalletAddress": "{address}",
  "permitSignature": "{Permit2 signature}"
}
```

### 8. Poll pull status

After submission or recovery, poll using the pull request ID. On `RESOLVED`, display `result.draws`. On `FAILED`, surface the returned error.

**GET** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/pull/status?requestId={requestId}` | `https://dev-api.renaiss.xyz:443/v2/gacha/pull/status?requestId={requestId}` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/pull/status?requestId={requestId}` | `https://api.renaiss.xyz:443/v2/gacha/pull/status?requestId={requestId}` |

### 9. List buyback offers

Read `offers` to display a current buyback quote, then recheck it before signing. The app matches the settlement, pack, token and vending machine, then selects an unexpired tier.

**GET** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/buyback/offers?buyerWalletAddress={address}&limit=100&offset=0` | `https://dev-api.renaiss.xyz:443/v2/gacha/buyback/offers?buyerWalletAddress={address}&limit=100&offset=0` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/buyback/offers?buyerWalletAddress={address}&limit=100&offset=0` | `https://api.renaiss.xyz:443/v2/gacha/buyback/offers?buyerWalletAddress={address}&limit=100&offset=0` |

### 10. Submit a signed buyback

After the wallet signs `BuybackUserAuthorization`, submit the reviewed USDT amount, network token address and settlement ID with that signature. The response supplies a buyback `requestId`.

**POST** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/buyback/request` | `https://dev-api.renaiss.xyz:443/v2/gacha/buyback/request` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/buyback/request` | `https://api.renaiss.xyz:443/v2/gacha/buyback/request` |

JSON body template

```json
{
  "buyerWalletAddress": "{address}",
  "cardPackId": "{pack UUID}",
  "buybackAuth": {
    "buybackIds": [
      "{settlementId}"
    ],
    "token": "{USDT address}",
    "amount": "{reviewed amount in base units}"
  },
  "userSignature": "{buyback signature}"
}
```

### 11. Poll buyback status

Use the buyback request ID after submission or recovery. On `COMPLETED`, the app checks `cardPackId` and `settlementIds` before clearing the pending record. On `FAILED`, it surfaces the error.

**GET** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/gacha/buyback/status?requestId={requestId}` | `https://dev-api.renaiss.xyz:443/v2/gacha/buyback/status?requestId={requestId}` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/gacha/buyback/status?requestId={requestId}` | `https://api.renaiss.xyz:443/v2/gacha/buyback/status?requestId={requestId}` |

### 12. Wallet collection

Open the collection for the selected wallet address and network. Display `collectibles` and fetch successive pages while `pagination.hasMore` and the page has items.

**GET** · Builder credentials required by the local proxy

| Network | App → local proxy | Proxy → Renaiss |
| --- | --- | --- |
| testnet | `http://127.0.0.1:18473/testnet/v2/users/{address}/collectibles?limit=30&offset=0` | `https://dev-api.renaiss.xyz:443/v2/users/{address}/collectibles?limit=30&offset=0` |
| mainnet | `http://127.0.0.1:18473/mainnet/v2/users/{address}/collectibles?limit=30&offset=0` | `https://api.renaiss.xyz:443/v2/users/{address}/collectibles?limit=30&offset=0` |

### 13. Wallet activities

The Activities tab requests `GET /v2/users/{address}/activities` on the selected network through the same wallet-read proxy. Send the supported event types with every request and use the response’s `nextCursor` to load older events, including when an intermediate page is empty. A null cursor ends the feed.

## Local recovery operations

These routes are implemented by the Mac proxy. The app uses `POST` with query parameters `owner` and `item` to resume a pending request, and `DELETE` with the same parameters plus `requestId` to clear the record. For pulls, include the selected `quantity` on the local lookup, submission, and cleanup requests. The proxy uses it to distinguish pending purchases of the same pack and forwards the signed request body to Renaiss. Both methods require the selected network's builder credentials in the proxy.

| Operation | Testnet | Mainnet | Value of `item` |
| --- | --- | --- | --- |
| Resume or clear pull | `http://127.0.0.1:18473/testnet/local/pull` | `http://127.0.0.1:18473/mainnet/local/pull` | Pack UUID |
| Resume or clear buyback | `http://127.0.0.1:18473/testnet/local/buyback` | `http://127.0.0.1:18473/mainnet/local/buyback` | Settlement ID |
