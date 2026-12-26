"""Fixed self-test tool bundled in the sandbox.v2 execution image.

Takes no arguments, reads no environment, touches no files: it prints one bounded
line and exits 0 so CI can prove the full execute -> cleanup -> patch path on the
stock base image without any operator toolchain.
"""

import sys


def main() -> int:
    sys.stdout.write("sandbox-exec selftest ok\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())