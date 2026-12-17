/* eslint-disable onekey/no-raw-error */

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function getCommandFailureDetails(result) {
  const details = [
    result.error?.message,
    result.signal ? `signal ${result.signal}` : '',
    typeof result.stderr === 'string' ? result.stderr.trim() : '',
    typeof result.stdout === 'string' ? result.stdout.trim() : '',
  ].filter(Boolean);
  return details[0] || '';
}

function assertCommandSucceeded(command, args, result) {
  if (result.status !== 0 || result.error) {
    const details = getCommandFailureDetails(result);
    throw new Error(
      `[mobileDevShellResource] Command failed: ${command} ${args[0] || ''}${details ? `: ${details}` : ''}`,
      { cause: result.error },
    );
  }
}

function runChecked(command, args, options = {}, spawnCommand = spawnSync) {
  const result = spawnCommand(command, args, {
    stdio: 'inherit',
    ...options,
  });
  assertCommandSucceeded(command, args, result);
}

class IosSimulatorEntitlementsError extends Error {
  constructor() {
    super(
      '[mobileDevShellResource] iOS Simulator shell is missing embedded entitlements; rebuild it with Xcode simulator signing enabled.',
    );
    this.name = 'IosSimulatorEntitlementsError';
  }
}

function assertIosSimulatorEntitlements(
  appDirectory,
  spawnCommand = spawnSync,
) {
  const args = ['otool', '-l', path.join(appDirectory, 'OneKeyWallet')];
  const result = spawnCommand('xcrun', args, { encoding: 'utf8' });
  assertCommandSucceeded('xcrun', args, result);
  // Simulator permissions live in Mach-O sections, not the ad-hoc signature.
  if (
    !/sectname __entitlements\s+segname __TEXT\b/u.test(result.stdout || '')
  ) {
    throw new IosSimulatorEntitlementsError();
  }
}

function signAndVerifyIosSimulatorApp(appDirectory, spawnCommand = spawnSync) {
  assertIosSimulatorEntitlements(appDirectory, spawnCommand);
  const hasValidSignature = (target) => {
    const args = ['--verify', '--deep', '--strict', target];
    const result = spawnCommand('codesign', args, { encoding: 'utf8' });
    if (result.error || result.signal)
      assertCommandSucceeded('codesign', args, result);
    return result.status === 0;
  };
  const signAndVerify = (target) => {
    runChecked(
      'codesign',
      ['--force', '--deep', '--sign', '-', target],
      {},
      spawnCommand,
    );
    runChecked(
      'codesign',
      ['--verify', '--deep', '--strict', target],
      {},
      spawnCommand,
    );
  };
  let resigned = false;
  // Repair vendor frameworks explicitly: deep signing can skip unsigned embedded code.
  const frameworksDirectory = path.join(appDirectory, 'Frameworks');
  if (fs.existsSync(frameworksDirectory)) {
    const frameworks = fs
      .readdirSync(frameworksDirectory)
      .filter(
        (framework) =>
          framework.endsWith('.framework') || framework.endsWith('.dylib'),
      );
    for (const framework of frameworks) {
      const frameworkPath = path.join(frameworksDirectory, framework);
      if (!hasValidSignature(frameworkPath)) {
        signAndVerify(frameworkPath);
        resigned = true;
      }
    }
  }
  if (resigned || !hasValidSignature(appDirectory)) {
    signAndVerify(appDirectory);
    resigned = true;
  }
  return { resigned };
}

module.exports = {
  IosSimulatorEntitlementsError,
  assertIosSimulatorEntitlements,
  signAndVerifyIosSimulatorApp,
};
