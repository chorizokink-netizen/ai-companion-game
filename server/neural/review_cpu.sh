#!/usr/bin/env bash
# Generate the same short test for both fictional portraits. No cloud API.
set -euo pipefail
if (( $# != 4 )); then
  echo "Usage: $0 /path/to/audiocpp_cli /path/to/talkinghead-realtime-f16.gguf /path/to/portraits /path/to/review" >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cli=$(realpath -- "$1"); model=$(realpath -- "$2"); portraits=$(realpath -- "$3")
mkdir -p -- "$4"; out=$(realpath -- "$4")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd -- "$work"
for id in mira mira-neutral marko; do
  case "$id" in
    mira) gender=female; mood=happy; gesture='[{"t":1.1,"type":"look_right","dur":0.8,"amp":6}]' ;;
    mira-neutral) gender=female; mood=neutral; gesture='[{"t":1.1,"type":"look_right","dur":0.8,"amp":8}]' ;;
    marko) gender=male; mood=neutral; gesture='[{"t":0.95,"type":"nod","dur":0.7,"amp":5}]' ;;
  esac
  seconds=${NEURAL_REVIEW_SECONDS:-2.45}
  ffmpeg -y -nostdin -loglevel error -i "$root/public/voice/greeting-$gender-day.wav" \
    -ar 16000 -ac 1 -t "$seconds" "$id.wav"
  mkdir -p "$id-rgb"
  ( time "$cli" --family talkinghead --task gen --backend cpu --threads "${NEURAL_REVIEW_THREADS:-4}" \
    --model "$model" --audio "$id.wav" --request-option "reference_image_file=$portraits/$id.jpg" \
    --request-option "emotion=$mood" --request-option head_motion=.63 --request-option "gestures=$gesture" \
    --out-dir "$id-rgb" --log ) >"$out/$id-cpu.log" 2>&1
  dims=$(sed -nE 's/.*RGB output: ([0-9]+x[0-9]+), 25 fps.*/\1/p' "$out/$id-cpu.log" | tail -1)
  [[ -n "$dims" ]]
  ffmpeg -y -nostdin -loglevel error -f image2 -c:v rawvideo -pixel_format rgb24 -video_size "$dims" \
    -framerate 25 -i "$id-rgb/talkinghead_video_%06d.rgb" -i "$id.wav" \
    -vf "scale=608:608,crop=390:608,pad=390:844:0:118:color=0x191c21,setsar=1" \
    -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -c:a aac -b:a 96k \
    -movflags +faststart -shortest "$out/$id-cpu.mp4"
  ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames,duration:format=duration,size \
    -of json "$out/$id-cpu.mp4" > "$out/$id-ffprobe.json"
  for pair in 'front:0.16' 'speech:0.92' 'motion:1.55'; do
    tag=${pair%:*}; sec=${pair#*:}
    if [[ -f "$id-rgb/talkinghead_video_$(printf '%06d' "$(awk -v t="$sec" 'BEGIN{print int(t*25)}')").rgb" ]]; then
      ffmpeg -y -nostdin -loglevel error -ss "$sec" -i "$out/$id-cpu.mp4" \
        -frames:v 1 -vf "scale=1170:2532" -c:v libwebp -quality 83 "$out/$id-$tag.webp"
    fi
  done
  rm -rf -- "$id-rgb"
done
