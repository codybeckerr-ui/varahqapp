"""Read-only inventory of expected Mac applications; never launches or modifies them."""
import json
from pathlib import Path
import plistlib
import platform
import shutil

def inventory():
    apps=[]
    for name in ("VectorCraft","PhotoCraft"):
        bundles=[]
        for folder in (Path("/Applications"),Path.home()/"Applications"):
            if not folder.exists():continue
            # Exact bundle name only; no search of PIOT folders or user artwork.
            bundle=folder/(name+".app")
            metadata=bundle/"Contents/Info.plist"
            if metadata.is_file():
                try:
                    with metadata.open("rb") as f:info=plistlib.load(f)
                    bundles.append({"bundle":str(bundle),"version":str(info.get("CFBundleShortVersionString","unknown"))})
                except (OSError,ValueError,plistlib.InvalidFileException):bundles.append({"bundle":str(bundle),"version":"unreadable"})
        cli=next((shutil.which(x) for x in (name.lower(),name) if shutil.which(x)),None)
        apps.append({"app":name,"bundles":bundles,"cli_candidate":cli,
                     "status":"inventory only; not verified safe to invoke"})
    return {"system":platform.system(),"machine":platform.machine(),"python":platform.python_version(),"apps":apps,
            "note":"No automation paths or customer folders scanned. Missing exact names do not prove the app is absent."}

if __name__=="__main__":
    print(json.dumps(inventory(),indent=2))
