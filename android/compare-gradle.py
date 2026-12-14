"""Temporary paired measurement on a single runner. No cache service writes."""
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

def digest(data):
    return hashlib.sha256(data).hexdigest()

apks = {}
for apk in sorted(Path("app/build/outputs/apk").glob("*/*.apk")):
    with zipfile.ZipFile(apk) as z:
        entries = sorted((e.filename, digest(z.read(e))) for e in z.infolist())
    print(apk.name, len(entries), digest(json.dumps(entries).encode()), "file", digest(apk.read_bytes()))
    apks[apk.name] = entries
tests = []
for xml in Path("app/build/test-results").glob("*/TEST-*.xml"):
    for case in ET.parse(xml).iter("testcase"):
        tests.append([xml.parent.name, case.attrib["classname"], case.attrib["name"], sorted(child.tag for child in case if child.tag in ("failure","error","skipped"))])
if sys.argv[1] == "build":
    assert len(apks) == 4
else:
    assert {t[0] for t in tests} == {"testDebugUnitTest", "testTrialUnitTest", "testReleaseUnitTest"}
    print(len(tests), "tests", digest(json.dumps(sorted(tests)).encode()))
Path(sys.argv[2]).write_text(json.dumps([apks, sorted(tests)], indent=1))
