#!/usr/bin/env bash
# Place the same face rectangle at identical coordinates in all local states.
# Extend the portrait with a low-detail blurred surround rather than zooming
# 390x480 up to the monitor height and cutting off both sides of the face.
set -euo pipefail
input=${1:?input MP4}
output=${2:?output MP4}
crop=${3:-null}
ffmpeg -v error -nostdin -y -filter_complex_threads 1 -i "$input" \
 -filter_complex "[0:v]$crop,scale=390:480,setsar=1,split[fg][bg];[bg]pad=390:844:0:182,fillborders=top=182:bottom=182:mode=smear,gblur=sigma=30,eq=brightness=-0.03:saturation=0.82[base];[fg]format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='255*min(1,min(Y/26,(H-1-Y)/26))'[portrait];[base][portrait]overlay=x=0:y=182:format=yuv420[out]" \
 -map '[out]' -an -c:v libx264 -threads 2 -preset fast -crf 22 -pix_fmt yuv420p -movflags +faststart "$output"
