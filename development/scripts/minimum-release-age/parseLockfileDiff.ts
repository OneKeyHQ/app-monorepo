import type { IPackageRef } from './checkPackageAge.ts';

/**
 * Parse a `git diff` of yarn.lock to extract added or changed npm resolutions.
 *
 * Yarn Berry lockfile entries look like:
 *   "package-name@npm:^1.0.0":
 *     version: 1.2.3
 *
 * Entry headers may use version ranges (^1.0.0, ~5.2.0, >=0.5.0), so we
 * match the header for the package name, then read the resolved version
 * from the +  version: line that follows (same approach as parseFullLockfile).
 */
export function parseLockfileDiff(diff: string): IPackageRef[] {
  const lines = diff.split('\n');
  const seen = new Set<string>();
  const results: IPackageRef[] = [];

  // Match added entry header lines like: +"lodash@npm:^4.0.0":
  const entryPattern = /^\+"(?:(@[^@]+\/[^@]+)|([^@"][^@]*))@npm:/;
  // Match resolution line to detect npm aliases, e.g.:
  //   resolution: "@onekeyfe/react-native-aes-crypto@npm:3.0.15"
  const resolutionPattern =
    /^\+\s+resolution:\s+"((?:@[^@]+\/)?[^@]+)@npm:([^"]+)"$/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const entryMatch = entryPattern.exec(line);
    if (entryMatch) {
      let name = entryMatch[1] || entryMatch[2];
      let version: string | undefined;
      // Look for version and resolution in the next few added lines
      for (let j = i + 1; j < Math.min(i + 8, lines.length); j += 1) {
        if (/^@@|^[+ ][^\s+]/.test(lines[j])) {
          break;
        }
        const versionMatch = /^\+\s+version:\s+(.+)$/.exec(lines[j]);
        if (versionMatch && !version) {
          version = versionMatch[1].trim();
        }
        // If the resolution points to a different package (npm alias),
        // use the real package name so registry lookup succeeds.
        const resMatch = resolutionPattern.exec(lines[j]);
        if (resMatch) {
          const resolvedName = resMatch[1];
          if (resolvedName !== name) {
            name = resolvedName;
          }
        }
      }
      if (version) {
        const key = `${name}@${version}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ name, version });
        }
      }
    } else {
      // Also catch in-place updates where an existing descriptor header is
      // unchanged in the diff, but its resolved npm version changed.
      const resMatch = resolutionPattern.exec(line);
      if (resMatch) {
        const name = resMatch[1];
        const version = resMatch[2];
        const key = `${name}@${version}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ name, version });
        }
      }
    }
  }

  return results;
}

/**
 * Parse the full yarn.lock content (not a diff) and extract all packages.
 *
 * Yarn Berry lockfile entries look like:
 *   "package-name@npm:^1.0.0":
 *     version: 1.2.3
 *
 * We look for lines that define a package entry and then read the
 * resolved version from the `version:` field that follows.
 */
export function parseFullLockfile(content: string): IPackageRef[] {
  const lines = content.split('\n');
  const seen = new Set<string>();
  const results: IPackageRef[] = [];

  // Match entry header lines like: "lodash@npm:^4.0.0, lodash@npm:^4.17.0":
  const entryPattern = /^"(?:(@[^@]+\/[^@]+)|([^@"][^@]*))@npm:/;
  const resolutionPattern =
    /^\s+resolution:\s+"((?:@[^@]+\/)?[^@]+)@npm:([^"]+)"$/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const entryMatch = entryPattern.exec(line);
    if (entryMatch) {
      let name = entryMatch[1] || entryMatch[2];
      let version: string | undefined;
      for (let j = i + 1; j < Math.min(i + 8, lines.length); j += 1) {
        const versionMatch = /^\s+version:\s+(.+)$/.exec(lines[j]);
        if (versionMatch && !version) {
          version = versionMatch[1].trim();
        }
        const resMatch = resolutionPattern.exec(lines[j]);
        if (resMatch) {
          const resolvedName = resMatch[1];
          if (resolvedName !== name) {
            name = resolvedName;
          }
        }
      }
      if (version) {
        const key = `${name}@${version}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ name, version });
        }
      }
    }
  }

  return results;
}
