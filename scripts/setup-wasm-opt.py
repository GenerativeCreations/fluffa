"""Install a pinned, hash-verified optimizer inside ignored .local/tools only."""
import hashlib
import platform
import subprocess
import tarfile
import urllib.request
from pathlib import Path

assert platform.system() == 'Darwin' and platform.machine() == 'arm64', 'This pinned artifact is for Apple Silicon macOS'
root = Path(__file__).resolve().parents[1] / '.local/tools'
root.mkdir(parents=True, exist_ok=True)
name = 'binaryen-version_131-arm64-macos.tar.gz'
expected = 'e441b48dc22163d209b4f05e44dc7210909b01237642b6c9ae48fd710a3ef83e'
url = f'https://github.com/WebAssembly/binaryen/releases/download/version_131/{name}'
archive = root / name
if not archive.exists():
    with urllib.request.urlopen(url, timeout=60) as response:
        archive.write_bytes(response.read())
assert hashlib.sha256(archive.read_bytes()).hexdigest() == expected, 'Archive hash mismatch; do not execute it'
with tarfile.open(archive) as tar:
    members = tar.getmembers()
    for member in members:
        assert (root / member.name).resolve().is_relative_to(root.resolve()), 'Unsafe archive path'
        assert member.isfile() or member.isdir(), 'Unexpected archive link or special file'
    for member in members:
        tar.extract(member, root)
binary = root / 'binaryen-version_131/bin/wasm-opt'
subprocess.run([str(binary), '--version'], check=True)
print(f'Use this directory explicitly in PATH for optimized release builds: {binary.parent}')
