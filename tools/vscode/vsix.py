"""Build and check the local, snippet-only extension with Python's standard library."""

from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json
import re
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUTPUT = ROOT / "dist/editor"
MANIFEST = "http://schemas.microsoft.com/developer/vsx-schema/2011"
CONTENT = "http://schemas.openxmlformats.org/package/2006/content-types"
PACKAGE = json.loads((HERE / "package.json").read_text(encoding="utf8"))
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf8"))["version"]
ARCHIVE = OUTPUT / f"bingox-snippets-{VERSION}.vsix"
SNIPPETS = "bingox.code-snippets"
ASSETS = {
    "Microsoft.VisualStudio.Code.Manifest": "extension/package.json",
    "Microsoft.VisualStudio.Services.Content.Details": "extension/README.md",
    "Microsoft.VisualStudio.Services.Content.License": "extension/LICENSE.txt",
}


def xml(node):
    return ET.tostring(node, encoding="utf-8", xml_declaration=True)


def manifest():
    root = ET.Element("PackageManifest", Version="2.0.0", xmlns=MANIFEST)
    meta = ET.SubElement(root, "Metadata")
    ET.SubElement(meta, "Identity", Id=PACKAGE["name"], Version=VERSION,
                  Publisher=PACKAGE["publisher"], Language="en-US")
    ET.SubElement(meta, "DisplayName").text = PACKAGE["displayName"]
    ET.SubElement(meta, "Description").text = PACKAGE["description"]
    ET.SubElement(meta, "Categories").text = "Snippets"
    props = ET.SubElement(meta, "Properties")
    ET.SubElement(props, "Property", Id="Microsoft.VisualStudio.Code.Engine",
                  Value=PACKAGE["engines"]["vscode"])
    ET.SubElement(meta, "License").text = "extension/LICENSE.txt"
    install = ET.SubElement(root, "Installation")
    ET.SubElement(install, "InstallationTarget", Id="Microsoft.VisualStudio.Code")
    ET.SubElement(root, "Dependencies")
    assets = ET.SubElement(root, "Assets")
    for kind, path in ASSETS.items():
        ET.SubElement(assets, "Asset", Type=kind, Path=path, Addressable="true")
    return xml(root)


def content_types():
    root = ET.Element("Types", xmlns=CONTENT)
    types = {
        "txt": "text/plain", "md": "text/markdown", "json": "application/json",
        "vsixmanifest": "text/xml", "code-snippets": "application/json",
    }
    for ext, mime in types.items():
        ET.SubElement(root, "Default", Extension=ext, ContentType=mime)
    return xml(root)


def files():
    # The installed extension does not include the rest of the documentation site.
    readme = (ROOT / "docs/editor.md").read_text(encoding="utf8")
    readme = re.sub(r"\]\(([a-z0-9-]+\.md)\)",
                    r"](https://github.com/ClarkPgOne/bingox/blob/main/docs/\1)", readme)
    return {
        "[Content_Types].xml": content_types(),
        "extension.vsixmanifest": manifest(),
        "extension/package.json": (HERE / "package.json").read_bytes(),
        "extension/README.md": readme.encode("utf8"),
        "extension/LICENSE.txt": (ROOT / "LICENSE").read_bytes(),
        "extension/" + SNIPPETS: (HERE / SNIPPETS).read_bytes(),
    }


def build():
    if PACKAGE["version"] != VERSION:
        raise ValueError("Update the editor manifest to the workspace version")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with ZipFile(ARCHIVE, "w") as archive:
        for name, data in files().items():
            # An explicit ZIP entry keeps timestamps and permissions reproducible.
            info = ZipInfo(name)
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED)
    (OUTPUT / SNIPPETS).write_bytes((HERE / SNIPPETS).read_bytes())
    print("Built", ARCHIVE.relative_to(ROOT), "and", (OUTPUT / SNIPPETS).relative_to(ROOT))


def verify():
    with ZipFile(ARCHIVE) as archive:
        expected = files()
        assert sorted(archive.namelist()) == sorted(expected)
        assert archive.testzip() is None
        for name, data in expected.items():
            assert archive.read(name) == data, name
        root = ET.fromstring(archive.read("extension.vsixmanifest"))
        assert root.tag == "{" + MANIFEST + "}PackageManifest"
        ns = {"": MANIFEST}
        ident = root.find("Metadata/Identity", ns)
        assert ident.get("Id") == PACKAGE["name"]
        assert ident.get("Publisher") == PACKAGE["publisher"]
        assert ident.get("Version") == PACKAGE["version"] == VERSION
        target = root.find("Installation/InstallationTarget", ns)
        assert target.get("Id") == "Microsoft.VisualStudio.Code"
        assets = root.findall("Assets/Asset", ns)
        assert {a.get("Type"): a.get("Path") for a in assets} == ASSETS
        types = ET.fromstring(archive.read("[Content_Types].xml"))
        extensions = {n.get("Extension") for n in types.findall("{" + CONTENT + "}Default")}
        for path in expected:
            if not path.endswith(".xml"):
                assert path.split(".")[-1] in extensions, path
        source = archive.read("extension/" + SNIPPETS)
        assert source == (OUTPUT / SNIPPETS).read_bytes()
        sys.stdout.buffer.write(source)


if __name__ == "__main__":
    if sys.argv[1:] == ["--verify"]:
        verify()
    else:
        build()
