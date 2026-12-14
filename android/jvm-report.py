from pathlib import Path
import xml.etree.ElementTree as ET
import re,html,hashlib
for path in sorted(Path("app/build/test-results").glob("test*UnitTest")):
    classes=[]
    cases=[]
    for f in path.glob("TEST-*.xml"):
        suite=ET.parse(f).getroot()
        classes.append((float(suite.get("time")),suite.get("name"),suite.get("tests"),suite.get("timestamp")))
        for case in suite.findall("testcase"):
            cases.append((float(case.get("time")),case.get("classname"),case.get("name"),[e.tag for e in case if e.tag in ["error","skipped","failure"]]))
    print("JVM_TOTAL",path.name,len(classes),len(cases),sum(t[0] for t in classes),hashlib.sha256(repr(sorted(c[1:] for c in cases)).encode()).hexdigest())
    for s in sorted(classes,reverse=True)[:12]: print("JVM_CLASS",*s)
    for c in sorted(cases,reverse=True)[:14]: print("JVM_CASE",*c)
for doc in sorted(Path("build/reports/profile").glob("*.html"))[-1:]:
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>",doc.read_text(),re.S):
        cells=[html.unescape(re.sub("<[^>]*>","",cell)).strip() for cell in re.findall(r"<td[^>]*>(.*?)</td>",tr,re.S)]
        if cells and (cells[0].startswith(":app:") or cells[0][:1].isupper()): print("JVM_PROFILE",*cells)
