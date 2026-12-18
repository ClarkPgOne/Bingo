"""Pack one staged delivery with stable metadata, path order and gzip header."""

import gzip
import sys
import tarfile
from pathlib import Path


def entries(path: Path):
    # Unlike rglob(), iterdir() propagates scan failures instead of skipping files.
    yield path
    if not path.is_symlink() and path.is_dir():
        for child in sorted(path.iterdir()):
            yield from entries(child)


def pack(root: Path, output: Path) -> None:
    # Construct entries from their payloads. Filesystem timestamps, user IDs,
    # extended attributes, umask and directory enumeration vary between builds.
    with output.open("wb") as raw:
        with gzip.GzipFile(fileobj=raw, filename="", mode="wb", mtime=0, compresslevel=9) as stream:
            with tarfile.open(fileobj=stream, mode="w|", format=tarfile.PAX_FORMAT) as archive:
                for path in entries(root):
                    name = path.relative_to(root.parent).as_posix()
                    if path.is_symlink():
                        raise ValueError(f"Unexpected symlink in delivery: {name}")
                    item = tarfile.TarInfo(name)
                    if path.is_dir():
                        item.type = tarfile.DIRTYPE
                        item.mode = 0o755
                        archive.addfile(item)
                    elif path.is_file():
                        item.mode = 0o644
                        item.size = path.stat().st_size
                        with path.open("rb") as data:
                            archive.addfile(item, data)
                    else:
                        raise ValueError(f"Unexpected delivery entry: {name}")


if __name__ == "__main__":
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
