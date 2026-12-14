"""Select host installation checks for root patch-package patches.

Only reviewed application packages with JS/TS-only targets can use Linux alone.
An unknown package, install/build input, native target, or unreadable patch keeps
the full host matrix. Package location alone does not describe runtime impact.
"""

from pathlib import PurePosixPath
import re
import subprocess
import sys


# These directories contain application code, not package installation tooling.
# Extend this list only after checking the package's install/build entry points.
APPLICATION_PATHS = {
    '@onekeyfe/react-native-native-list': ('src/', 'lib/module/', 'lib/typescript/'),
    '@tamagui/web': ('src/', 'dist/', 'types/'),
    '@sentry/browser': ('src/', 'build/'),
    '@revenuecat/purchases-js': ('src/', 'dist/'),
}
JS_SUFFIXES = {'.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts'}
INSTALL_DIRECTORIES = {'scripts', 'bin', 'vendor', 'native', 'android', 'ios', 'mac', 'win', 'linux'}


def git(*args, input=None):
    return subprocess.check_output(['git', *args], input=input, stderr=subprocess.PIPE)


def application_target(target):
    parts = PurePosixPath(target).parts
    if not parts or parts[0] != 'node_modules' or '..' in parts:
        return False
    package_end = 3 if len(parts) > 1 and parts[1].startswith('@') else 2
    package = '/'.join(parts[1:package_end])
    relative = '/'.join(parts[package_end:])
    return (
        package in APPLICATION_PATHS
        and relative.startswith(APPLICATION_PATHS[package])
        and PurePosixPath(relative).suffix in JS_SUFFIXES
        and not INSTALL_DIRECTORIES.intersection(parts[package_end:-1])
        and not re.search(r'(^|/)(?:preinstall|postinstall|install|prepare|rebuild)(?:\.|/|$)', relative)
    )


def application_patch(data):
    # Let Git handle quoting and validate hunk syntax. Do not treat binary,
    # renamed, executable, or symlink targets as ordinary application sources.
    if not data.startswith(b'diff --git ') or re.search(
        rb'^(?:GIT binary patch|Binary files |old mode |new mode |rename from |rename to |(?:new|deleted) file mode (?!100644))',
        data, re.MULTILINE,
    ):
        return False
    try:
        entries = git('apply', '--numstat', '-z', input=data).decode('utf-8').split('\0')
    except (subprocess.CalledProcessError, UnicodeDecodeError):
        return False
    targets = []
    for entry in filter(None, entries):
        fields = entry.split('\t', 2)
        if len(fields) != 3 or not fields[0].isdigit() or not fields[1].isdigit():
            return False
        targets.append(fields[2])
    return bool(targets) and all(application_target(target) for target in targets)


def patch_requires_matrix(base, head, path):
    # Inspect both revisions: deleting or replacing a native/install patch must
    # not hide its former impact. A missing side is valid only for add/delete.
    seen = False
    for revision in (base, head):
        exists = git('ls-tree', '-z', revision, '--', path)
        if not exists:
            continue
        if not exists.startswith(b'100644 blob '):
            return True
        seen = True
        if not application_patch(git('show', f'{revision}:{path}')):
            return True
    return not seen


def select_matrix(base, head):
    changed = git('diff', '--no-renames', '--name-only', '-z', base, head, '--', 'patches/')
    paths = [path for path in changed.decode('utf-8').split('\0') if path]
    matrix = False
    for path in paths:
        full = not path.endswith('.patch') or patch_requires_matrix(base, head, path)
        matrix |= full
        print(f"{path}: {'full host matrix' if full else 'Linux-only application patch'}", file=sys.stderr)
    return matrix


def main():
    try:
        matrix = select_matrix(*sys.argv[1:])
    except (OSError, subprocess.CalledProcessError, UnicodeDecodeError, ValueError) as error:
        print(f'::warning::Cannot classify patches; retaining full host matrix: {error}', file=sys.stderr)
        matrix = True
    print(str(matrix).lower())


if __name__ == '__main__':
    main()
