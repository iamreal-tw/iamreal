"""Instrument input preparation in a disposable copy of the checkout."""

import sys
from pathlib import Path

worktree = Path(sys.argv[1]).resolve()
if (worktree / ".git").exists():
    sys.exit("use a git archive or other disposable copy without .git")
web = worktree / "web"
(web / "bench.ts").write_text(Path(__file__).with_name("crl-profile.ts").read_text())
path = web / "src/crl/crl.ts"
source = path.read_text()
for anchor, inserted in [
    (
        "  if (!(await rsaVerify",
        "  const verifyStarted = performance.now();\n",
    ),
    (
        "  const problem = extensionProblem(c.extensions);",
        "  const verifyMS = performance.now() - verifyStarted;\n",
    ),
    ("  const keys = new Uint32Array((c.entryCount + 1)", "  const dedupStarted = performance.now();\n"),
    ("  const low127 = emptySlots(count);", "  const dedupEnded = performance.now();\n"),
    (
        "  return { crlNumber, thisUpdate: c.thisUpdate",
        """  Object.assign(globalThis, { crlProfile: {
    verifyMS,
    serialChecksAndDedupMS: dedupEnded - dedupStarted,
    collisionMS: performance.now() - dedupEnded,
  } });
""",
    ),
]:
    assert source.count(anchor) == 1, anchor
    source = source.replace(anchor, inserted + anchor, 1)
path.write_text(source)
