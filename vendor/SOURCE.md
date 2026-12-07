# min2phase C++ source and binary

The runtime module is the compiled min2phase WASM, stored as deterministic
gzip. Node's built-in zlib expands it in memory before instantiation; no
external code, installation, subprocess, or temporary file is needed.

SHA-256 of the decompressed WASM:
`a20db7e8359e480ad5dd1703f28a7f76d7c96eb4e035036465be931fae004587`

Complete corresponding source, the build script, and upstream attribution
are in `min2phase-cxx-source.tar.gz`. Extract and build from the repository root:

```sh
tar -xzf vendor/min2phase-cxx-source.tar.gz -C vendor
sh vendor/min2phase-cxx-source/build.sh
```

The table is built in memory from the solved state and tracks edge flip, slice
position, and corner twist together. It stores exact distances through radius
eight and uses nine as the lower bound for unvisited states. The solver
keeps its original deterministic node cap. A bounded refinement searches for
a shorter solution with three moves after phase two. The search visits cube
orientations and considers one order of adjacent opposite-face turns, which
commute. The entry replays every answer before returning it.

To package a rebuilt binary:

```sh
python - <<'PY'
from pathlib import Path
import gzip
p = Path('vendor/min2phase-cxx.wasm')
p.with_suffix('.wasm.gz').write_bytes(gzip.compress(p.read_bytes(), mtime=0))
PY
```

See `../NOTICE` for copyright attribution and the complete GPL licence.
