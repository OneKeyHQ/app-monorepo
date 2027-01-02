const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function shortHash(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 8);
}

// All workspace scripts in the same checkout share one identity, including
// paths reached through symlinks or with different drive-letter casing.
function getWorktreeHash(rootDir) {
  let root = path.resolve(rootDir);
  try {
    root = fs.realpathSync(root);
  } catch {
    // Keep the absolute path when the checkout cannot be resolved.
  }
  return shortHash(process.platform === 'win32' ? root.toLowerCase() : root);
}

// CI restores caches by their fixed names.
function getWorktreeCacheSuffix(rootDir, isCI) {
  return isCI ? '' : `-${getWorktreeHash(rootDir)}`;
}

module.exports = { getWorktreeCacheSuffix, getWorktreeHash, shortHash };
