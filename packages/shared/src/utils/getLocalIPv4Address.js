const os = require('node:os');

function getLocalIPv4Address() {
  for (const addresses of Object.values(os.networkInterfaces())) {
    // Match the default selection order and loopback filtering of ip.address().
    const ipv4 = addresses?.find(
      ({ family, address }) =>
        (family === 'IPv4' || family === 4) && !address.startsWith('127.'),
    );
    if (ipv4) {
      return ipv4.address;
    }
  }
  return '127.0.0.1';
}

module.exports = { getLocalIPv4Address };
