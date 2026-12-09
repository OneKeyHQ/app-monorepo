// cspell:ignore lavamoat

const { enabledTargets } = require('./targets.cjs');

const policyFiles = enabledTargets.map(({ policy }) => `lavamoat/${policy}`);
const generatedPolicyPaths = [...policyFiles];

function isGeneratedPolicyFile(file) {
  return policyFiles.includes(file);
}

module.exports = { generatedPolicyPaths, isGeneratedPolicyFile };
