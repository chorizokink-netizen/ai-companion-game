#!/usr/bin/env bash
# Use the production RGB adapter. No square reformat, synthetic borders or
# repeated video: every delivered review frame is rendered from the same WAV.
set -euo pipefail
if (( $# < 4 )); then
  echo "Usage: $0 /path/to/audiocpp_cli /path/to/talkinghead-realtime-f16.gguf /path/to/portraits /path/to/review [portrait-id ...]" >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cli=$(realpath -- "$1"); model=$(realpath -- "$2"); portraits=$(realpath -- "$3")
mkdir -p -- "$4"; out=$(realpath -- "$4")
shift 4
ids=("$@")
if (( ${#ids[@]} == 0 )); then ids=(mira-01 mira-02 mira-03 marko-01 marko-02 marko-03); fi
ffmpeg=${NEURAL_FFMPEG:-ffmpeg}; ffprobe=${NEURAL_FFPROBE:-ffprobe}; py=${NEURAL_PYTHON:-python3}
seconds=${NEURAL_REVIEW_SECONDS:-12}; width=360; height=640; fps=24
threads=${NEURAL_REVIEW_THREADS:-4}; device=${NEURAL_REVIEW_DEVICE:-cpu}; timeout=${NEURAL_REVIEW_TIMEOUT:-1200}
[[ $device == cpu || $device == cuda ]] || { echo 'NEURAL_REVIEW_DEVICE must be cpu or cuda' >&2; exit 2; }
"$py" - "$seconds" "${NEURAL_REVIEW_TEST_SHORT:-0}" <<'PY'
import sys
length = float(sys.argv[1])
if not (0.25 if sys.argv[2] == "1" else 10) <= length <= 15:
    raise SystemExit("Review videos must be 10–15 seconds. NEURAL_REVIEW_TEST_SHORT=1 is only for fixtures.")
PY
# The owner may point this at a large mounted volume. Model-frame spill is
# about 200 MiB per 12-second take, so avoid a small system tmpfs by default.
scratch=${NEURAL_REVIEW_TMPDIR:-$out}
work=$(mktemp -d "$scratch/.neural-review.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT

prepare_voice(){
  local cast=$1 gender=$2 base="$root/public/voice" outro
  if [[ -n ${NEURAL_REVIEW_AUDIO_DIR:-} ]]; then
    "$ffmpeg" -nostdin -y -loglevel error -i "$NEURAL_REVIEW_AUDIO_DIR/$cast.wav" \
      -af apad -t "$seconds" -ar 16000 -ac 1 -c:a pcm_s16le "$work/$cast.wav"
    return
  fi
  outro="$base/greeting-$gender-$cast-farewell.wav"
  "$ffmpeg" -nostdin -y -loglevel error -i "$base/greeting-$gender-day.wav" \
    -i "$base/greeting-$gender-understand.wav" -i "$base/greeting-$gender-photo.wav" -i "$outro" \
    -filter_complex '[0:a]apad=pad_dur=0.6[a];[1:a]apad=pad_dur=0.5[b];[2:a]apad=pad_dur=0.6[c];[a][b][c][3:a]concat=n=4:v=0:a=1,apad[out]' \
    -map '[out]' -t "$seconds" -ar 16000 -ac 1 -c:a pcm_s16le "$work/$cast.wav"
}

for id in "${ids[@]}"; do
  [[ $id =~ ^(mira|marko)([-_][a-zA-Z0-9_-]+)?$ ]] || { echo "Invalid review id: $id" >&2; exit 2; }
  case "$id" in
    mira*) cast=mira; gender=female ;;
    marko*) cast=marko; gender=male ;;
  esac
  source=''
  for ext in jpg jpeg png webp; do
    if [[ -f "$portraits/$id.$ext" ]]; then source="$portraits/$id.$ext"; break; fi
  done
  [[ -n $source ]] || { echo "Missing portrait: $id (JPG, PNG or WebP)" >&2; exit 2; }
  [[ -s $work/$cast.wav ]] || prepare_voice "$cast" "$gender"
  mkdir -p -- "$work/$id"
  movie="$work/$id/$id.mp4"
  printf '[%s] %s: %ss at %sx%s/%s fps\n' "$device" "$id" "$seconds" "$width" "$height" "$fps"
  ( time TMPDIR="$work/$id" "$py" "$root/server/neural/audiocpp_driver.py" \
      --cli "$cli" --model "$model" --ffmpeg "$ffmpeg" --ffprobe "$ffprobe" \
      --threads "$threads" --timeout "$timeout" --portrait "$source" \
      --audio "$work/$cast.wav" --width "$width" --height "$height" --fps "$fps" \
      --device "$device" --mode speech --emotion "${NEURAL_REVIEW_EMOTION:-neutral}" ) 2>"$out/$id-$device.log" \
    | "$ffmpeg" -nostdin -y -loglevel error -f rawvideo -pix_fmt rgb24 -video_size "${width}x${height}" -framerate "$fps" -i pipe:0 \
        -i "$work/$cast.wav" -map 0:v:0 -map 1:a:0 -t "$seconds" -vf setsar=1 -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p \
        -c:a aac -b:a 96k -movflags +faststart "$movie"
  "$ffprobe" -v error -show_entries stream=codec_type,codec_name,width,height,sample_aspect_ratio,avg_frame_rate,nb_frames,duration:format=duration,size \
    -of json "$movie" > "$work/$id/$id-ffprobe.json"
  "$py" - "$work/$id/$id-ffprobe.json" "$seconds" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    clip = json.load(f)
v, a = clip["streams"]
length = float(sys.argv[2])
if ((v["codec_name"], a["codec_name"], v["width"], v["height"], v["sample_aspect_ratio"]) != ("h264","aac",360,640,"1:1")
        or abs(float(clip["format"]["duration"]) - length) > 0.10
        or abs(int(v["nb_frames"]) - length * 24) > 1):
    raise SystemExit("Incomplete or non-9:16 review video")
PY
  for pair in 'front:0.14' 'speech:2.55' 'motion:7.80'; do
    label=${pair%:*}; at=${pair#*:}
    if awk -v t="$at" -v duration="$seconds" 'BEGIN {exit !(t<duration)}'; then
      "$ffmpeg" -nostdin -y -loglevel error -ss "$at" -i "$movie" -frames:v 1 \
        -vf 'scale=1170:2532:force_original_aspect_ratio=increase:flags=lanczos,crop=1170:2532:exact=1,setsar=1' \
        -c:v libwebp -quality 83 "$work/$id/$id-$label.webp"
    fi
  done
  mv -- "$movie" "$out/$id-$device.mp4"
  mv -- "$work/$id/$id-ffprobe.json" "$out/$id-ffprobe.json"
  for frame in "$work/$id/"*.webp; do [[ -f $frame ]] && mv -- "$frame" "$out/"; done
  rm -rf -- "$work/$id"
done
