#!/usr/bin/env bash
# MFA 3.4.5 / FFmpeg are external tools; downloads are pinned, not bundled.
set -euo pipefail
packs=$(realpath "${1:?v4 packs directory}")
work=$(realpath -m "${2:?fresh scratch directory}")
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$work/models" "$work/state"
export MFA_ROOT_DIR="$work/state" OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
root=https://github.com/MontrealCorpusTools/mfa-models/releases/download
fetch() {
  local url=$1 path=$2 sha=$3
  if [[ ! -f "$path" ]]; then curl --fail --silent --show-error --location "$url" -o "$path"; fi
  printf '%s  %s\n' "$sha" "$path" | sha256sum --check -
}
fetch "$root/acoustic-ukrainian_mfa-v2.0.0/ukrainian_mfa.zip" "$work/models/acoustic.zip" 251a05411404e88b2448c62b19dba3e10b13114d710720fff2e7a28d4d0ba1a7
fetch "$root/dictionary-ukrainian_mfa-v2.0.0/ukrainian_mfa.dict" "$work/models/lexicon.dict" dfdaf26c31b688e3431d25c130647a43d647536b4bb5fff66fc74e423960b476
fetch "$root/g2p-ukrainian_mfa-v2.0.0/ukrainian_mfa.zip" "$work/models/g2p.zip" 8b815d88161e093412e2607facf434dbd02885f9f69c268bc59ef172c4111c00
python "$here/prepare_mfa.py" --packs "$packs" --out "$work/corpus"
python - "$work" <<'PY'
from pathlib import Path
import sys
a=Path(sys.argv[1])
m=a/"models"
words={x.split()[0] for x in (m/"lexicon.dict").read_text(encoding="utf-8").splitlines() if x.strip()}
unknown={x for p in (a/"corpus").glob("*/*.lab") for x in p.read_text(encoding="utf-8").split()}-words
(m/"oov.txt").write_text("".join(w+"\n" for w in sorted(unknown)),encoding="utf-8")
PY
if [[ -s "$work/models/oov.txt" ]]; then
  mfa g2p "$work/models/oov.txt" "$work/models/g2p.zip" "$work/models/oov.dict" --no_use_mp --num_pronunciations 2
fi
python - "$work/models" <<'PY'
from pathlib import Path
import sys
m=Path(sys.argv[1]); new=m/"oov.dict"; base=(m/"lexicon.dict").read_bytes()
expected=set((m/"oov.txt").read_text(encoding="utf-8").split())
p=new.read_text(encoding="utf-8").splitlines() if expected else []
assert expected=={i.split()[0] for i in p}
extra=[]
for row in p:
    word,*phones=row.split()
    extra.append(f"{word}\t0.5\t0.5\t1.0\t1.0\t"+" ".join(phones))
(m/"extended.dict").write_bytes(base.rstrip()+("\n"+"\n".join(extra)+"\n").encode())
PY
mfa align "$work/corpus" "$work/models/extended.dict" "$work/models/acoustic.zip" "$work/aligned" \
  --output_format json --num_jobs 5 --no_use_mp --clean
python "$here/import_mfa.py" --packs "$packs" --aligned "$work/aligned" --out "$work/phones.json"
