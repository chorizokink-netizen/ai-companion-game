#!/usr/bin/env bash
set -euo pipefail
# Usage after sourcing emsdk_env.sh: ./build-wasm.sh checkout output
src="$(realpath "$1")"
out="$(realpath -m "$2")"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$out"
# Upstream turns -pthread on unconditionally for its browser demos. Omit for Pages,
# where SharedArrayBuffer/COOP/COEP isn't assumed. The call uses exactly one thread.
sed -i '/set(CMAKE_C_FLAGS.*-pthread/d; /set(CMAKE_CXX_FLAGS.*-pthread/d' "$src/CMakeLists.txt"
emcmake cmake -S "$src" -B "$out/build" \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=OFF -DWHISPER_BUILD_SERVER=OFF \
  -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_CCACHE=OFF -DBUILD_SHARED_LIBS=OFF \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS=-msimd128 -DCMAKE_CXX_FLAGS=-msimd128
cmake --build "$out/build" --target whisper -j "${BUILD_JOBS:-4}"
mapfile -t libs < <(find "$out/build" -name '*.a' -type f | sort)
em++ "$here/wasm-bench.cpp" -I"$src/include" -I"$src/ggml/include" -O3 -msimd128 \
  -Wl,--start-group "${libs[@]}" -Wl,--end-group \
  --no-entry -s MODULARIZE=1 -s EXPORT_NAME=WhisperBench -s ENVIRONMENT=web,node \
  -s INITIAL_MEMORY=134217728 -s TOTAL_STACK=5242880 -s ALLOW_MEMORY_GROWTH=1 \
  -s FORCE_FILESYSTEM=1 -s EXPORTED_FUNCTIONS=_malloc,_free,_load_model,_transcribe \
  -s EXPORTED_RUNTIME_METHODS=ccall,UTF8ToString,FS,HEAPF32 -o "$out/runtime.js"
