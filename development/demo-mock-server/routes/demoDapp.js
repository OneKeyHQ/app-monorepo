const DEMO_DAPP_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>OneKey Local Demo DApp</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #0f1115; color: #f5f7fa; margin: 0; padding: 20px; }
    h1 { font-size: 20px; margin-bottom: 8px; }
    p { color: #9aa4b2; font-size: 13px; margin-top: 0; }
    .card { background: #181c23; border: 1px solid #2a313d; border-radius: 12px; padding: 14px; margin-bottom: 14px; }
    button { width: 100%; padding: 12px; margin: 6px 0; border-radius: 10px; border: 0; font-size: 15px; font-weight: 600; background: #00b812; color: #fff; cursor: pointer; }
    button.secondary { background: #262d38; color: #e5eaf2; }
    pre { background: #0b0d10; padding: 10px; border-radius: 8px; overflow-x: auto; font-size: 12px; color: #8be9fd; white-space: pre-wrap; word-break: break-all; }
  </style>
</head>
<body>
  <h1>OneKey Local Demo DApp</h1>
  <p>Offline Web3 test bench served from 127.0.0.1:18080/demo-dapp</p>

  <div class="card">
    <div><strong>Connected Account:</strong> <span id="account">Not connected</span></div>
    <div><strong>Chain ID:</strong> <span id="chain">-</span></div>
  </div>

  <div class="card">
    <button onclick="connectWallet()">1. Connect Wallet (eth_requestAccounts)</button>
    <button class="secondary" onclick="signPersonal()">2. Personal Sign (personal_sign)</button>
    <button class="secondary" onclick="signTypedData()">3. Sign TypedData V4</button>
    <button class="secondary" onclick="sendDemoTx()">4. Send 0.001 ETH Demo Tx</button>
  </div>

  <div class="card">
    <strong>Latest Output:</strong>
    <pre id="output">Ready.</pre>
  </div>

  <script>
    let currentAccount = null;

    function logOut(val) {
      document.getElementById('output').textContent =
        typeof val === 'string' ? val : JSON.stringify(val, null, 2);
    }

    function getProvider() {
      const p = window.$onekey?.ethereum || window.ethereum;
      if (!p) throw new Error('Injected Ethereum provider not found');
      return p;
    }

    async function connectWallet() {
      try {
        const provider = getProvider();
        const accounts = await provider.request({ method: 'eth_requestAccounts' });
        const chainId = await provider.request({ method: 'eth_chainId' });
        currentAccount = accounts[0];
        document.getElementById('account').textContent = currentAccount || '-';
        document.getElementById('chain').textContent = chainId || '-';
        logOut({ connected: accounts, chainId });
      } catch (err) {
        logOut('Error: ' + (err?.message || String(err)));
      }
    }

    async function signPersonal() {
      try {
        const provider = getProvider();
        if (!currentAccount) await connectWallet();
        const msg = 'OneKey Demo Mock Verification @ ' + new Date().toISOString();
        const sig = await provider.request({
          method: 'personal_sign',
          params: [msg, currentAccount],
        });
        logOut({ method: 'personal_sign', message: msg, signature: sig });
      } catch (err) {
        logOut('Error: ' + (err?.message || String(err)));
      }
    }

    async function signTypedData() {
      try {
        const provider = getProvider();
        if (!currentAccount) await connectWallet();
        const typedData = {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
            ],
            DemoOrder: [
              { name: 'owner', type: 'address' },
              { name: 'note', type: 'string' },
            ],
          },
          primaryType: 'DemoOrder',
          domain: { name: 'OneKey Demo DApp', version: '1', chainId: 1 },
          message: { owner: currentAccount, note: 'Offline Demo Signed TypedData' },
        };
        const sig = await provider.request({
          method: 'eth_signTypedData_v4',
          params: [currentAccount, JSON.stringify(typedData)],
        });
        logOut({ method: 'eth_signTypedData_v4', signature: sig });
      } catch (err) {
        logOut('Error: ' + (err?.message || String(err)));
      }
    }

    async function sendDemoTx() {
      try {
        const provider = getProvider();
        if (!currentAccount) await connectWallet();
        const txHash = await provider.request({
          method: 'eth_sendTransaction',
          params: [{
            from: currentAccount,
            to: '0x71c7656ec7ab88b098defb751b7401b5f6d8976f',
            value: '0x38d7ea4c68000', // 0.001 ETH
          }],
        });
        logOut({ method: 'eth_sendTransaction', txHash });
      } catch (err) {
        logOut('Error: ' + (err?.message || String(err)));
      }
    }
  </script>
</body>
</html>`;

function handleDemoDappRoute({ pathname, res }) {
  if (pathname === '/demo-dapp' || pathname === '/demo-dapp/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(DEMO_DAPP_HTML);
    return { handledRaw: true };
  }
  return null;
}

module.exports = {
  handleDemoDappRoute,
};
