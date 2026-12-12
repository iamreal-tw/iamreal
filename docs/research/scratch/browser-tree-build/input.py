"""Recreate the 339,764 synthetic keys used for the original browser timing."""
import hashlib
import sys
from pathlib import Path


def keys(count):
    seed = 7

    def next_word():
        nonlocal seed
        seed = (seed * 6364136223846793005 + 1442695040888963407) % (1 << 64)
        return seed

    for _ in range(count):
        high, low = next_word(), next_word()
        yield (((high << 64) | low) >> 1).to_bytes(20, "little")


if __name__ == "__main__":
    data = b"".join(keys(int(sys.argv[2]) if len(sys.argv) > 2 else 339764))
    Path(sys.argv[1]).write_bytes(data)
    print(hashlib.sha256(data).hexdigest(), len(data))
