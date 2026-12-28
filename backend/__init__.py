import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent

for _path in (str(BACKEND_DIR), str(ROOT_DIR)):
    if _path not in sys.path:
        sys.path.insert(0, _path)
