#!/usr/bin/env bash
set -euo pipefail
export EMSDK_QUIET=1
python ./emsdk/emsdk.py activate --embedded 4.0.20
source ./emsdk/emsdk_env.sh
export EM_CACHE="$PWD/emsdk/upstream/emscripten/cache"
root=$PWD
cd upstream/ffmpeg
./configure --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib --nm=emnm \
 --enable-cross-compile --target-os=none --arch=wasm32 --disable-everything \
 --disable-autodetect --disable-programs --disable-doc --disable-debug --disable-network \
 --disable-avdevice --disable-avfilter --disable-avformat --disable-swresample --disable-swscale \
 --disable-pthreads --disable-w32threads --disable-os2threads --disable-runtime-cpudetect --disable-x86asm \
 --enable-small --enable-decoder=h264,aac --extra-cflags='-O3 -msimd128 -fno-stack-protector'
make -j4 libavcodec/libavcodec.a libavutil/libavutil.a
cd "$root"
emcc streaming-h264-aac-packed.c -I upstream/ffmpeg upstream/ffmpeg/libavcodec/libavcodec.a \
 upstream/ffmpeg/libavutil/libavutil.a -O3 -msimd128 --no-entry -sMODULARIZE=1 -sEXPORT_ES6=1 \
 -sENVIRONMENT=web,worker,node -sFILESYSTEM=0 -sINITIAL_MEMORY=16777216 -sSTACK_SIZE=65536 \
 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=33554432 -sABORTING_MALLOC=0 \
 '-sEXPORTED_FUNCTIONS=["_malloc","_free","_clip_begin","_clip_close","_clip_send","_clip_flush","_clip_receive","_clip_width","_clip_height","_clip_pts","_clip_plane","_clip_stride","_clip_matrix","_clip_range","_clip_copy_i420","_aac_begin","_aac_send","_aac_flush","_aac_receive","_aac_channels","_aac_rate","_aac_samples","_aac_pcm","_aac_close"]' \
 '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]' -o h264-packed-core.mjs
sha256sum h264-packed-core.{mjs,wasm}
wc -c h264-packed-core.{mjs,wasm}
