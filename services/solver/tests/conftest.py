import sys
from pathlib import Path

# The service is run from its own directory (`uvicorn solver.app:app`), and the
# tests import it the same way rather than through an installed package.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
