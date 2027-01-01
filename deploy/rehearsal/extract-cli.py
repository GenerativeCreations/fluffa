"""Extract only the verified archive's CLI regular file, never its other paths."""
import hashlib
from pathlib import Path
import sys
import tarfile


def extract(archive, output):
    if archive.stat().st_size != 57448078:
        raise ValueError('CLI archive size mismatch')
    h = hashlib.sha256()
    with archive.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    if h.hexdigest() != '24f5c011a1c5b14e9458f230f67f4700f2c89ce1d26bfee35c1f4d3570dc1ac8':
        raise ValueError('CLI archive digest mismatch')
    with tarfile.open(archive, 'r:gz') as tar:
        member = tar.getmember('spacetimedb-cli')
        if not member.isfile() or member.size > 150_000_000:
            raise ValueError('CLI must be a bounded regular archive member')
        source = tar.extractfile(member)
        header = source.read(64)
        if header[:6] != b'\x7fELF\x02\x01' or header[18:20] != b'\x3e\x00':
            raise ValueError('CLI must be ELF64 little-endian AMD64')
        with output.open('xb') as stream:
            stream.write(header)
            for block in iter(lambda: source.read(1024 * 1024), b''):
                stream.write(block)
    output.chmod(0o755)


if __name__ == '__main__':
    extract(Path(sys.argv[1]), Path(sys.argv[2]))
