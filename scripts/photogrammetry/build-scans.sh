#!/usr/bin/env bash
# Standalone experimental assets only. This does not edit production avatars.
set -euo pipefail

src="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="${1:-/tmp/tykho-photogrammetry}"
mkdir -p "$work/mira-scan"
cd "$work"
b="${BLENDER:-blender}"
n="${BLENDER_THREADS:-4}"
# Original, unquantized #77 Rocketbox donor; production compressed files are not
# substituted as Blender 4.3 cannot read their Meshopt/KTX2 extensions natively.
donor=https://raw.githubusercontent.com/chorizokink-netizen/ai-companion-game/187a35aa8e8932134cb05f9d26974b51b11ca24a/public/avatars
lps=https://raw.githubusercontent.com/mrdoob/three.js/3fd1b8ca6599f9df1a47e546dfc985fd2ac21a8e/examples/models/gltf/LeePerrySmith
hsr=https://huggingface.co/datasets/digitalrealitylab/HSRD-100/resolve/d4d8029fd97e4823573555a5812743d21553693a
pose=HSR0015-Body-023

fetch(){ if test ! -f "$2"; then curl -fLSs --retry 2 "$1" -o "$2.part"; mv "$2.part" "$2"; fi; }
fetch "$donor/marko-rb.glb" marko-donor.glb
fetch "$donor/mira-rb.glb" mira-donor.glb
fetch "$lps/LeePerrySmith.glb" LeePerrySmith.glb
fetch "$lps/Map-COL.jpg" Map-COL.jpg
if test ! -f "mira-scan/${pose}_LOD1.obj" || test ! -f "mira-scan/${pose}_LOD1_u0_v0_diffuse.png"; then
 fetch "$hsr/data/HSR0015/$pose/scans/$pose-Scan-LOD1.zip" mira-lod1.zip
 # Extract only the licensed scan mesh and color image; don't use the pose/photo archive.
 unzip -oq mira-lod1.zip "${pose}_LOD1.obj" "${pose}_LOD1_u0_v0_diffuse.png" -d mira-scan
fi
sha256sum --check <<'HASHES'
77884b010ec1f1cad86f4e634ccfa3d348dca291b106b9e66233bbcf16550207  marko-donor.glb
721ffbeab0c437190f80ad79778919d9989c794c0f09bd9353ad4ed4b7f0bf66  mira-donor.glb
402b8a8ac9f03232e6d64b5962929703a069daf99d3c49ac8eb0e48bedc9c576  LeePerrySmith.glb
e976d73b31407f8d0967412bf468019ed26a5d5a32cf5811aabff7e816458a65  Map-COL.jpg
543a17a7bc3206ce8cbede62c3dabdef8f72e4949e88b23d2bf8a7952e9cc195  mira-scan/HSR0015-Body-023_LOD1.obj
19b30e8d9fa147d99db0f2a7808d1e131ef7892fb6d0093929bc6734838b6ca7  mira-scan/HSR0015-Body-023_LOD1_u0_v0_diffuse.png
HASHES
"$b" -b -t "$n" --python-exit-code 1 -P "$src/scan_reference.py" -- LeePerrySmith.glb marko-source-albedo.png --albedo Map-COL.jpg --orig-uv --padding 1.10 --size 1536
"$b" -b -t "$n" --python-exit-code 1 -P "$src/scan_reference.py" -- "mira-scan/${pose}_LOD1.obj" mira-source-albedo.png --albedo "mira-scan/${pose}_LOD1_u0_v0_diffuse.png" --crop .31 --size 2048
"$b" -b -t "$n" --python-exit-code 1 -P "$src/transfer_scan.py" -- "$src/marko.json"
"$b" -b -t "$n" --python-exit-code 1 -P "$src/transfer_scan.py" -- "$src/mira.json"
node "$src/pack_scan.mjs" marko-photoreal.glb marko-scan.glb 'Infinite, 3D Head Scan by Lee Perry-Smith (CC BY 3.0); fitted and animated adaptation'
node "$src/pack_scan.mjs" mira-photoreal.glb mira-scan.glb 'HSRD-100 by Digital Reality Lab (www.digitalrealitylab.com), CC BY 4.0, scan HSR0015-Body-023; fitted and animated adaptation'
sha256sum marko-scan.glb mira-scan.glb
