#!/usr/bin/env bash
# Local synthetic portrait comparison. Requires the reviewed audio.cpp binary,
# its Ampixa F16 GGUF, the chosen PNG portraits and consent-safe Piper WAV.
set -euo pipefail
d=$(cd -- "${1:?review working directory required}" && pwd)
id=${2:?candidate ID required}
[[ $id =~ ^(mira|marko)-0[1-3]$ ]] || exit 2
role=${id%-*}
threads=${NEURAL_THREADS:-7}
source="$d/input/$id.png"
audio="$d/audio/$role.wav"
out="$d/evidence/$id.mp4"
[[ ! -e "$out" ]] || exit 0
mkdir -p "$d"/{frames,logs,evidence}
exec 9>"$d/logs/$id.lock"
flock -n 9 || exit 3
run="$d/frames/$id"
mkdir -p "$run"
rm -f -- "$run"/talkinghead_video_*.rgb "$run"/talkinghead_video_*.rgb.tmp
# Full-bleed input. Exactly 9:16 from the selected source; no pad or stretch.
test "$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x "$source" | awk -Fx '$1*16==$2*9{print 1}')" = 1
ffmpeg -y -nostdin -loglevel error -i "$source" -frames:v 1 -vf 'scale=360:640:flags=lanczos,setsar=1' -q:v 2 "$run/portrait.jpg"
if [[ $role == mira ]]; then
 gesture='[{"t":2.5,"type":"look_right","dur":1.0,"amp":6},{"t":6.9,"type":"nod","dur":1.0,"amp":4}]'
else
 gesture='[{"t":2.8,"type":"look_left","dur":1.0,"amp":6},{"t":7.1,"type":"nod","dur":1.0,"amp":5}]'
fi
tool=${AUDIOCPP_HOME:-"$d/toolchain/audiocpp"}
{
  time "$tool/audiocpp_cli" --family talkinghead --task gen --mode streaming --backend cpu --threads "$threads" \
    --model "$tool/model.gguf" --audio "$audio" --request-option "reference_image_file=$run/portrait.jpg" \
    --request-option emotion=neutral --request-option head_motion=.64 --request-option drive_eyes=true \
    --request-option "gestures=$gesture" --out-dir "$run" --log
} >"$d/logs/$id.log" 2>&1
dims=$(sed -nE 's/.*RGB output: ([0-9]+x[0-9]+), 25 fps.*/\1/p' "$d/logs/$id.log" | tail -1)
if [[ -z "$dims" ]]; then
  test "$(stat -c '%s' "$run/talkinghead_video_000000.rgb")" -eq $((360*640*3))
  dims=360x640
fi
test "$dims" = 360x640
ffmpeg -y -nostdin -loglevel error -f image2 -c:v rawvideo -pixel_format rgb24 -video_size "$dims" \
  -framerate 25 -i "$run/talkinghead_video_%06d.rgb" -i "$audio" \
  -vf setsar=1 -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -c:a aac -b:a 88k \
  -movflags +faststart -shortest "$d/evidence/$id-encoding.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames,duration:format=duration,size \
  -of json "$d/evidence/$id-encoding.mp4" > "$d/evidence/$id-ffprobe.json"
python - "$d/evidence/$id-ffprobe.json" <<'PY'
import json,sys
m=json.load(open(sys.argv[1]))
v=m["streams"][0]
assert 10 <= float(m["format"]["duration"]) <= 15
assert (v["width"],v["height"],v["avg_frame_rate"]) == (360,640,"25/1")
assert int(v["nb_frames"]) >= 250
assert m["streams"][1]["codec_name"]=="aac"
PY
for pair in 'front:0.16' 'speech:3.1' 'turn:7.3'; do
 tag=${pair%:*}; sec=${pair#*:}
 ffmpeg -y -nostdin -loglevel error -ss "$sec" -i "$d/evidence/$id-encoding.mp4" \
   -frames:v 1 -c:v libwebp -quality 86 "$d/evidence/$id-$tag.webp"
done
mv "$d/evidence/$id-encoding.mp4" "$out"
rm -rf -- "$run"
