"""Inspect and repair a CocoaPods CDN cache using directory-relative I/O."""

import json
import os
import stat
import sys
from contextlib import ExitStack


class UnsafeCacheEntry(Exception):
    """The cache entry could not be verified."""


def directory_identity(info):
    return (info.st_dev, info.st_ino, info.st_uid, info.st_mode)


def file_identity(info):
    if info is None:
        return None
    return (*directory_identity(info), info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def entry_stat(parent, name):
    try:
        return os.stat(name, dir_fd=parent, follow_symlinks=False)
    except FileNotFoundError:
        return None


def open_directories(stack, parent, names, chain):
    for name in names:
        descriptor = os.open(
            name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent
        )
        stack.callback(os.close, descriptor)
        chain.append((parent, name, directory_identity(os.fstat(descriptor))))
        parent = descriptor
    return parent


def open_regular_file(stack, directory, name, *, owner=None):
    info = entry_stat(directory, name)
    identity = file_identity(info)
    if info is None:
        return None, (directory, name, identity)
    if not stat.S_ISREG(info.st_mode) or (owner is not None and info.st_uid != owner):
        raise UnsafeCacheEntry()
    descriptor = os.open(
        name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory
    )
    stack.callback(os.close, descriptor)
    if file_identity(os.fstat(descriptor)) != identity:
        raise UnsafeCacheEntry()
    return descriptor, (directory, name, identity)


def read_bytes(descriptor):
    with os.fdopen(descriptor, "rb", closefd=False) as stream:
        return stream.read()


def check_directories(chain):
    for parent, name, identity in chain:
        info = entry_stat(parent, name)
        if info is None or directory_identity(info) != identity:
            raise UnsafeCacheEntry()


def check_file(entry):
    parent, name, identity = entry
    if file_identity(entry_stat(parent, name)) != identity:
        raise UnsafeCacheEntry()


def inspect_trunk(stack, trunk):
    names = trunk.split("/")[1:]
    if not trunk.startswith("/") or not names or names[-1] != "trunk":
        raise UnsafeCacheEntry()
    if any(name in ("", ".", "..") for name in names):
        raise UnsafeCacheEntry()

    root = os.open("/", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    stack.callback(os.close, root)
    chain = []
    directory = open_directories(stack, root, names, chain)
    descriptor, metadata_entry = open_regular_file(
        stack, directory, "CocoaPods-version.yml"
    )
    if descriptor is None:
        raise UnsafeCacheEntry()
    contents = read_bytes(descriptor).decode("utf-8")
    check_directories(chain)
    check_file(metadata_entry)
    # Preserve full inode and timestamp precision across the Node process.
    snapshot = [list(map(str, entry[2])) for entry in [*chain, metadata_entry]]
    return directory, chain, metadata_entry, {"contents": contents, "snapshot": snapshot}


def reject_json_constant(_constant):
    raise ValueError()


def repair_spec(stack, trunk, expected, spec_name, directories):
    if any(
        name in ("", ".", "..") or "/" in name for name in [spec_name, *directories]
    ):
        raise UnsafeCacheEntry()

    trunk_fd, chain, metadata_entry, metadata = inspect_trunk(stack, trunk)
    if metadata["snapshot"] != expected:
        raise UnsafeCacheEntry()
    version = open_directories(stack, trunk_fd, directories, chain)
    owner = os.getuid()
    if os.fstat(version).st_uid != owner:
        return "foreign-owner"

    etag_name = f"{spec_name}.etag"
    spec, spec_entry = open_regular_file(stack, version, spec_name, owner=owner)
    etag, etag_entry = open_regular_file(stack, version, etag_name, owner=owner)
    corrupt = False
    if spec is not None:
        try:
            json.loads(
                read_bytes(spec).decode("utf-8-sig"),
                parse_int=str,
                parse_constant=reject_json_constant,
            )
        except ValueError:
            corrupt = True

    check_directories(chain)
    check_file(metadata_entry)
    check_file(spec_entry)
    check_file(etag_entry)
    if corrupt:
        # Each check is separate from unlinkat. The pinned directory bounds
        # removal to these basenames even if an entry changes in that interval.
        if etag is not None:
            os.unlink(etag_name, dir_fd=version)
            check_directories(chain)
            check_file(metadata_entry)
            check_file((version, etag_name, None))
        check_file(spec_entry)
        os.unlink(spec_name, dir_fd=version)
        check_directories(chain)
    return "retry"


def main():
    operation, trunk, *args = sys.argv[1:]
    result = None
    try:
        if not {os.open, os.stat, os.unlink} <= os.supports_dir_fd:
            raise UnsafeCacheEntry()
        with ExitStack() as stack:
            if operation == "inspect":
                _, _, _, result = inspect_trunk(stack, trunk)
            elif operation == "repair":
                snapshot, spec_name, *directories = args
                result = repair_spec(
                    stack, trunk, json.loads(snapshot), spec_name, directories
                )
    except (UnsafeCacheEntry, OSError, ValueError, NotImplementedError, RecursionError):
        pass
    print(json.dumps(result))


if __name__ == "__main__":
    main()
