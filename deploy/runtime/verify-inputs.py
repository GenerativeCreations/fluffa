#!/usr/bin/env python3
"""Verify patched source and the explicit Fluffa WASM-only release graph."""
import argparse
import hashlib
import json
import re
from pathlib import Path
import subprocess

PACKAGE = Path(__file__).resolve().parent
PROFILE_FLAGS = ['--no-default-features', '--features', 'fluffa-wasm-only']
FORBIDDEN_PACKAGES = {'v8', 'deno_core_icudata'}


def digest(path):
    hasher = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            hasher.update(block)
    return hasher.hexdigest()


def check_file(path, expected):
    if not path.is_file() or path.is_symlink() or digest(path) != expected:
        raise ValueError(f'Input hash/type mismatch: {path}')


def verify_graph(tree, inputs):
    check_profile(inputs)
    if tree.is_symlink() or not tree.is_file():
        raise ValueError('Expected regular selected Cargo tree')
    lines = tree.read_text().splitlines()
    packages = set()
    for line in lines:
        match = re.fullmatch(r'([A-Za-z0-9_-]+) v([0-9][^\s]*)(?: .*)?', line)
        if not match:
            raise ValueError('Malformed selected Cargo tree; use --prefix none --format {p}')
        packages.add(match.group(1))
    if not lines or not lines[0].startswith('spacetimedb-standalone v'):
        raise ValueError('Selected Cargo tree must start with standalone host')
    found = packages & FORBIDDEN_PACKAGES
    if found:
        raise ValueError('WASM-only normal/build graph contains forbidden native JS packages: ' + ', '.join(sorted(found)))
    return {'selected_graph_sha256': digest(tree), 'package_names': len(packages),
            'v8_icu_absence_verified': True, 'native_binary_profile_verified': False}


def check_profile(inputs):
    profile = inputs.get('runtime_profile', {})
    if (profile.get('name') != 'fluffa-wasm-only' or profile.get('cargo_flags') != PROFILE_FLAGS
            or set(profile.get('forbidden_packages', [])) != FORBIDDEN_PACKAGES or 'v8' in inputs):
        raise ValueError('Explicit WASM-only runtime profile/input contract mismatch')


def verify(source=None, v8=None, apply=False, package=PACKAGE, cargo_tree=None):
    manifest = json.loads((package / 'manifest.json').read_text())
    inputs = json.loads((package / 'linux-inputs.json').read_text())
    check_profile(inputs)
    patch = package / 'spacetimedb-2.6.0-fluffa.patch'
    check_file(patch, manifest['patch_sha256'])
    check_file(package / 'LICENSE.spacetimedb.txt', manifest['upstream_license_sha256'])
    if v8 is not None:
        raise ValueError('V8 archives are forbidden for the selected WASM-only release profile')
    if source is not None:
        def git(*args):
            output = subprocess.check_output(['git', '-C', str(source), *args], text=True)
            return output if '-z' in args else output.strip()
        if git('rev-parse', 'HEAD') != manifest['base_commit']:
            raise ValueError('Runtime upstream commit mismatch')
        check_file(source / 'LICENSE.txt', manifest['upstream_license_sha256'])
        if apply:
            if git('status', '--porcelain', '--untracked-files=all', '--ignored'):
                raise ValueError('Patch application requires a pristine upstream checkout')
            subprocess.run(['git', '-C', str(source), 'apply', '--check', str(patch)], check=True)
            subprocess.run(['git', '-C', str(source), 'apply', str(patch)], check=True)
        for name, expected in manifest['files'].items():
            path = source / name
            if not path.resolve().is_relative_to(source.resolve()):
                raise ValueError('Manifest path escapes the source tree')
            check_file(path, expected)
        # Git ignores intentionally exclude task-owned compiler/cache output.
        # Everything that can differ as tracked source or ordinary untracked
        # source/config must belong to the hashed patch manifest.
        changed = set()
        for args in [('diff', '--no-renames', '--name-only', '-z'),
                     ('diff', '--cached', '--no-renames', '--name-only', '-z'),
                     ('ls-files', '--others', '--exclude-standard', '-z')]:
            changed.update(name for name in git(*args).split('\0') if name)
        unexpected = changed - set(manifest['files'])
        if unexpected:
            raise ValueError('Unexpected source/config changes outside runtime manifest: ' + ', '.join(sorted(unexpected)))
    elif apply:
        raise ValueError('--apply requires --source')
    result = {'package_verified': True, 'patched_source_verified': source is not None,
              'ignored_build_outputs_verified': False, 'runtime_profile': 'fluffa-wasm-only',
              'selected_graph_verified': False, 'linux_build_verified': False}
    if cargo_tree is not None:
        result.update(verify_graph(cargo_tree, inputs))
        result['selected_graph_verified'] = True
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--v8', type=Path)
    parser.add_argument('--cargo-tree', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.source, args.v8, args.apply, cargo_tree=args.cargo_tree), indent=2))
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'Runtime input verification failed: {error}\n')


if __name__ == '__main__':
    main()
