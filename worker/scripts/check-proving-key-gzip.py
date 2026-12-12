"""Verify one complete gzip member and print the SHA-256 of the stored bytes."""

import hashlib
import sys
import zlib


def verify(path, expected_bytes, expected_sha256):
    # gzip.decompress() and several streaming gzip APIs read multiple members.
    # zlib's gzip decoder stops at the first member and validates its trailer.
    decoder = zlib.decompressobj(wbits=31)
    compressed = hashlib.sha256()
    uncompressed = hashlib.sha256()
    length = 0
    with open(path, "rb") as source:
        while chunk := source.read(64 * 1024):
            compressed.update(chunk)
            while chunk:
                if decoder.eof:
                    raise ValueError("gzip has trailing data or another member")
                decoded = decoder.decompress(chunk, min(1024 * 1024, expected_bytes - length + 1))
                if decoder.unused_data:
                    raise ValueError("gzip has trailing data or another member")
                length += len(decoded)
                if length > expected_bytes:
                    raise ValueError(f"uncompressed length exceeds {expected_bytes} bytes")
                uncompressed.update(decoded)
                chunk = decoder.unconsumed_tail
    if not decoder.eof:
        raise ValueError("incomplete gzip member")
    if length != expected_bytes:
        raise ValueError(f"uncompressed length is {length}, expected {expected_bytes} bytes")
    if uncompressed.hexdigest() != expected_sha256:
        raise ValueError("uncompressed SHA-256 does not match")
    return compressed.hexdigest()


if __name__ == "__main__":
    try:
        print(verify(sys.argv[1], int(sys.argv[2]), sys.argv[3]))
    except (OSError, ValueError, zlib.error) as error:
        sys.exit(str(error))
