"""Hash a single gzip member, rejecting bytes after the stream as the app does."""

import hashlib
import sys
import zlib


def digest(path):
    hashed = hashlib.sha256()
    decoder = zlib.decompressobj(wbits=31)
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(64 * 1024), b""):
            while chunk:
                hashed.update(decoder.decompress(chunk, max_length=1024 * 1024))
                if decoder.unused_data:
                    raise ValueError("trailing bytes after the gzip member")
                chunk = decoder.unconsumed_tail
    if not decoder.eof:
        raise ValueError("incomplete gzip member")
    return hashed.hexdigest()


if __name__ == "__main__":
    try:
        print(digest(sys.argv[1]))
    except (OSError, ValueError, zlib.error):
        sys.exit(1)
