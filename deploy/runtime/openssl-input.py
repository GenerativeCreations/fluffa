#!/usr/bin/env python3
"""Build the pinned OpenSSL C input locally; verify selected Cargo static linkage."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tarfile

PACKAGE = Path(__file__).resolve().parent


def sha256(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def regular(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f'Expected regular input: {path}')


def checked(path, expected):
    regular(path)
    if sha256(path) != expected['sha256'] or path.stat().st_size != expected['size']:
        raise ValueError(f'OpenSSL input hash/size mismatch: {path}')


def verify_archive(archive, inputs):
    checked(archive, inputs)
    root = 'openssl-' + inputs['version']
    with tarfile.open(archive, 'r:gz') as tar:
        names = set()
        total = 0
        for member in tar:
            parts = Path(member.name).parts
            if (not parts or parts[0] != root or '..' in parts or member.name.startswith('/')
                    or not (member.isfile() or member.isdir()) or member.name in names):
                raise ValueError('Unsafe or duplicate OpenSSL archive member')
            names.add(member.name)
            total += member.size
            if total > 512 * 1024 * 1024 or len(names) > 50000:
                raise ValueError('OpenSSL archive exceeds bounded extraction')
        item = tar.getmember(root + '/VERSION.dat')
        data = tar.extractfile(item).read().decode('ascii')
        fields = dict(re.findall(r'^(MAJOR|MINOR|PATCH)=(\d+)$', data, re.M))
        if '.'.join(fields.get(k, '') for k in ('MAJOR', 'MINOR', 'PATCH')) != inputs['version']:
            raise ValueError('OpenSSL archive version mismatch')
    return root


def extract_archive(archive, work, inputs):
    # Bookworm Python 3.11 does not universally provide tarfile's data_filter.
    # The verified archive permits only directories and regular files; create
    # those explicitly with exclusive writes, preserving no special mode bits.
    verify_archive(archive, inputs)
    with tarfile.open(archive, 'r:gz') as tar:
        for member in tar:
            destination = work / member.name
            if member.isdir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as source, destination.open('xb') as output:
                    shutil.copyfileobj(source, output)
                destination.chmod(member.mode & 0o777)


def verify_signature(archive, signature, key, inputs, gpg=None):
    checked(signature, inputs['signature'])
    checked(key, inputs['signing_key'])
    if not gpg:
        return False
    # A caller-owned fresh GNUPGHOME keeps trust/import state out of global homes.
    import tempfile
    with tempfile.TemporaryDirectory(prefix='fluffa-openssl-pgp-') as home:
        keyring = str(Path(home) / 'trusted.gpg')
        subprocess.run([gpg, '--batch', '--no-options', '--homedir', home,
                        '--dearmor', '--output', keyring, str(key)], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        result = subprocess.run(['gpgv', '--homedir', home, '--keyring', keyring,
                                '--status-fd', '1', str(signature), str(archive)],
                                check=True, capture_output=True)
        # Signature notations are raw bytes, so status lines are not always UTF-8.
        valid = [line.split() for line in result.stdout.split(b'\n') if line.startswith(b'[GNUPG:] VALIDSIG ')]
        if len(valid) != 1 or valid[0][-1] != inputs['signing_key']['fingerprint'].encode():
            raise ValueError('OpenSSL signature did not match canonical primary fingerprint')
    return True


def target_for_host():
    selected = {( 'Linux', 'x86_64'): 'linux-x86_64',
                ('Darwin', 'arm64'): 'darwin64-arm64-cc',
                ('Darwin', 'x86_64'): 'darwin64-x86_64-cc'}
    try:
        return selected[(platform.system(), platform.machine())]
    except KeyError:
        raise ValueError('Unsupported native OpenSSL build host') from None


def build(archive, signature, key, work, inputs, gpg=None, checksum_only=False, jobs=2):
    archive, signature, key = (p.absolute() for p in (archive, signature, key))
    root = verify_archive(archive, inputs)
    verified_pgp = verify_signature(archive, signature, key, inputs, gpg)
    if not verified_pgp and not checksum_only:
        raise ValueError('A GPG executable is required; explicit native checksum-only preparation is not release signature clearance')
    if jobs not in (1, 2):
        raise ValueError('OpenSSL build is limited to one or two jobs')
    work = work.absolute()
    if any(c.isspace() for c in str(work)):
        raise ValueError('OpenSSL make requires a canonical space-free build directory')
    if work.exists() or work.is_symlink() or any(p.is_symlink() for p in work.parents):
        raise ValueError('OpenSSL build requires a fresh directory with no symlink ancestors')
    work.mkdir(mode=0o700)
    source, prefix = work / root, work / 'install'
    extract_archive(archive, work, inputs)
    target = target_for_host()
    command = ['perl', './Configure', target, 'no-shared', 'no-module',
               '--prefix=' + str(prefix), '--openssldir=' + str(prefix / 'ssl'), '--libdir=lib']
    env = os.environ.copy()
    # Never inherit compiler flags, preload paths, provider locations or system installs.
    for name in ('CFLAGS', 'CXXFLAGS', 'CPPFLAGS', 'LDFLAGS', 'CC', 'CXX', 'AR', 'RANLIB',
                 'CPATH', 'C_INCLUDE_PATH', 'CPLUS_INCLUDE_PATH', 'LIBRARY_PATH',
                 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'DYLD_FALLBACK_LIBRARY_PATH',
                 'OPENSSL_CONF', 'OPENSSL_MODULES', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES'):
        env.pop(name, None)
    with (work / 'build.log').open('w') as log:
        for args in [command, ['make', '-j' + str(jobs)],
                     ['make', 'test', 'TESTS=test_sanity test_verify'], ['make', 'install_sw']]:
            subprocess.run(args, cwd=source, env=env, stdout=log, stderr=subprocess.STDOUT, check=True)
    record = {'schema_version': 1, 'version': inputs['version'], 'source_sha256': inputs['sha256'],
              'recipe_script_sha256': sha256(Path(__file__)),
              'source_size': inputs['size'], 'signature_verified': verified_pgp,
              'signing_fingerprint': inputs['signing_key']['fingerprint'] if verified_pgp else None,
              'signature_sha256': inputs['signature']['sha256'], 'configure': command,
              'target': target, 'prefix': str(prefix), 'cargo_link_verified': False,
              'files': {name: sha256(prefix / name) for name in
                        ['lib/libssl.a', 'lib/libcrypto.a', 'include/openssl/opensslv.h', 'include/openssl/configuration.h']},
              'build_log_sha256': sha256(work / 'build.log'),
              'compiler': subprocess.check_output(['cc', '--version'], text=True),
              'openssl_cli': subprocess.check_output([str(prefix / 'bin/openssl'), 'version', '-a'], env=env, text=True)}
    if not record['openssl_cli'].startswith('OpenSSL ' + inputs['version'] + ' '):
        raise ValueError('Built OpenSSL executable version mismatch')
    (work / 'provenance.json').write_text(json.dumps(record, indent=2) + '\n')
    return record


def verify_cargo_link(prefix, provenance, cargo_output, inputs):
    regular(provenance)
    record = json.loads(provenance.read_text())
    prefix = prefix.absolute()
    if (record.get('version') != inputs['version'] or record.get('source_sha256') != inputs['sha256']
            or record.get('prefix') != str(prefix)):
        raise ValueError('OpenSSL build provenance/source/prefix mismatch')
    for name in ('lib/libssl.a', 'lib/libcrypto.a', 'include/openssl/opensslv.h', 'include/openssl/configuration.h'):
        regular(prefix / name)
        if sha256(prefix / name) != record['files'][name]:
            raise ValueError('OpenSSL installed input changed')
    regular(cargo_output)
    lines = set(cargo_output.read_text().splitlines())
    required = {'cargo:rustc-link-search=native=' + str(prefix / 'lib'),
                'cargo:rustc-link-lib=static=ssl', 'cargo:rustc-link-lib=static=crypto',
                'cargo:include=' + str(prefix / 'include'), 'cargo:version_number=305000a0'}
    if not required.issubset(lines):
        raise ValueError('Cargo openssl-sys did not select the pinned static input/version')
    ssl_crypto = {line for line in lines if line.startswith('cargo:rustc-link-lib=')
                  and line.rsplit('=', 1)[-1] in ('ssl', 'crypto')}
    if ssl_crypto != {'cargo:rustc-link-lib=static=ssl', 'cargo:rustc-link-lib=static=crypto'}:
        raise ValueError('Cargo openssl-sys contains conflicting SSL/crypto linkage directives')
    searches = {line for line in lines if line.startswith('cargo:rustc-link-search=')}
    if searches != {'cargo:rustc-link-search=native=' + str(prefix / 'lib')}:
        raise ValueError('Cargo openssl-sys contains an unexpected library search path')
    return {'schema_version': 1, 'openssl_version': inputs['version'],
            'provenance_sha256': sha256(provenance), 'cargo_output_sha256': sha256(cargo_output),
            'static_archives': {n: record['files'][n] for n in ('lib/libssl.a', 'lib/libcrypto.a')},
            'cargo_selection_verified': True, 'runtime_linked_version_test_required': True,
            'signature_verified': record['signature_verified']}


def verify_cargo_target(prefix, provenance, cargo_target, inputs):
    # A fresh Docker target has only this input. Native reused targets must pass
    # the precise current build-script output instead, not unrelated old outputs.
    outputs = sorted(cargo_target.glob('*/build/openssl-sys-*/output'))
    if not outputs:
        raise ValueError('No Cargo openssl-sys build outputs found')
    return {'cargo_outputs': [verify_cargo_link(prefix, provenance, p, inputs) for p in outputs],
            'runtime_linked_version_test_required': True}


def check_cargo_env(prefix, env=None):
    env = os.environ if env is None else env
    prefix = prefix.absolute()
    expected = {'OPENSSL_NO_VENDOR': '1', 'OPENSSL_STATIC': '1', 'OPENSSL_DIR': str(prefix),
                'OPENSSL_LIB_DIR': str(prefix / 'lib'), 'OPENSSL_INCLUDE_DIR': str(prefix / 'include')}
    for name, value in env.items():
        if re.search(r'(^|_)OPENSSL_(NO_VENDOR|STATIC|DIR|LIB_DIR|INCLUDE_DIR|LIBS)$', name):
            if name not in expected or value != expected[name]:
                raise ValueError('Conflicting generic or target-prefixed OpenSSL selection: ' + name)
    if any(env.get(name) != value for name, value in expected.items()):
        raise ValueError('Required explicit static OpenSSL build environment is missing')
    return {'explicit_openssl_environment_verified': True, 'cargo_selection_verified': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inputs', type=Path, default=PACKAGE / 'linux-inputs.json')
    sub = parser.add_subparsers(dest='command', required=True)
    b = sub.add_parser('build')
    for name in ('archive', 'signature', 'key', 'work'):
        b.add_argument('--' + name, type=Path, required=True)
    b.add_argument('--gpg')
    b.add_argument('--checksum-only-native', action='store_true')
    b.add_argument('--jobs', type=int, default=2)
    v = sub.add_parser('verify-cargo-link')
    for name in ('prefix', 'provenance', 'output'):
        v.add_argument('--' + name, type=Path, required=True)
    choice = v.add_mutually_exclusive_group(required=True)
    choice.add_argument('--cargo-output', type=Path)
    choice.add_argument('--cargo-target', type=Path)
    e = sub.add_parser('check-cargo-env')
    e.add_argument('--prefix', type=Path, required=True)
    args = parser.parse_args()
    try:
        inputs = json.loads(args.inputs.read_text())['openssl']
        if args.command == 'build':
            record = build(args.archive, args.signature, args.key, args.work, inputs,
                           args.gpg, args.checksum_only_native, args.jobs)
        elif args.command == 'verify-cargo-link':
            record = (verify_cargo_link(args.prefix, args.provenance, args.cargo_output, inputs)
                      if args.cargo_output else verify_cargo_target(args.prefix, args.provenance, args.cargo_target, inputs))
            with args.output.open('x') as f:
                f.write(json.dumps(record, indent=2) + '\n')
        else:
            record = check_cargo_env(args.prefix)
        print(json.dumps(record, indent=2))
    except (OSError, ValueError, KeyError, tarfile.TarError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'OpenSSL input verification failed: {error}\n')


if __name__ == '__main__':
    main()
