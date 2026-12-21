"""Validate local V2 test references, optionally against the original design folder."""
import csv
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
EXPECTED = [
    f"{letter}{n:02d}"
    for letter, count in zip("ABCDEFG", (5, 19, 10, 13, 6, 20, 6))
    for n in range(1, count + 1)
]
DEVICES = set("A02 A03 B15 B17 D08 D11 E05".split())


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        data = list(csv.DictReader(handle, strict=True))
    for index, row in enumerate(data, 2):
        if None in row or None in row.values():
            raise ValueError(f"{path.name}:{index} 列数不一致")
    return data


def verify_reference(ref):
    file, _, name = ref.partition("#")
    path = (ROOT / file).resolve()
    if not path.is_relative_to(ROOT) or not path.is_file():
        raise ValueError(f"找不到 {file}")
    if name:
        declaration = name
        if file.endswith(".go"):
            declaration = "func " + name + "("
        elif file.endswith(".cjs"):
            declaration = "function " + name + "("
        if declaration not in path.read_text(encoding="utf-8"):
            raise ValueError(f"测试名无效 {ref}")


def check():
    cases = rows(HERE / "cases.csv")
    if [r["设计编号"] for r in cases] != EXPECTED:
        raise ValueError("设计编号缺失、重复或顺序错误")
    refs = set()
    for r in cases:
        code = r["设计编号"]
        if r["用例ID"] != "V2-" + code or not all(v.strip() for v in r.values()):
            raise ValueError(f"{code} 用例 ID 错误或字段为空")
        for label in ("实现位置", "前端或联动脚本与测试名", "后端或联动脚本与测试名"):
            if not r[label].startswith("无自动化"):
                refs.update(r[label].split(" | "))
        for number in re.findall(r"[A-G]\d{2}", r["关联编号"]):
            if number not in EXPECTED:
                raise ValueError(f"{code} 关联编号无效 {number}")
    for ref in sorted(refs):
        verify_reference(ref)
    template = rows(HERE / "device-records.csv")
    if {r["设计编号"] for r in template} != DEVICES:
        raise ValueError("真机模板编号不全")
    guide = (HERE / "devices.md").read_text(encoding="utf-8")
    for number in DEVICES:
        if f"## M-{number}" not in guide:
            raise ValueError(f"缺少设备操作 {number}")
    for doc in HERE.glob("*.md"):
        for link in re.findall(r"\]\(([^)]+)\)", doc.read_text(encoding="utf-8")):
            if not (HERE / link.split("#")[0]).is_file():
                raise ValueError(f"{doc.name} 引用缺失 {link}")
    if len(sys.argv) == 2:
        for file in ["coverage.csv", "acceptance.csv"]:
            original = rows(Path(sys.argv[1]) / file)
            for a, b in zip(cases, original, strict=True):
                if a["设计编号"] != b["编号"] or a["设计点"] != b["设计点"]:
                    raise ValueError(f"{file} 对照错误 {a['设计编号']}")
            print(f"{file} 原始编号和设计点一致")
    print(f"{len(cases)} 个用例，{len(refs)} 个文件或命名引用，{len(DEVICES)} 项真机模板")


if __name__ == "__main__":
    check()
