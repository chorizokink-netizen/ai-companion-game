#!/usr/bin/env bash
# One exact simulator at a time; each case generates independent coverage and
# a fresh app container. Only the ephemeral diagnostic app/device is removed.
set -euo pipefail
device="$1"; seconds="$2"; report="$3"
mkdir -p "$report"
envfile="$(mktemp)"; server=""; udid=""; created=0
cleanup(){
 if [ -n "$server" ];then kill "$server" 2>/dev/null || true;wait "$server" 2>/dev/null || true;fi
 if [ -n "$udid" ];then
  xcrun simctl uninstall "$udid" design.lppl.miradiag 2>/dev/null || true
  xcrun simctl shutdown "$udid" 2>/dev/null || true
  if [ "$created" = 1 ];then xcrun simctl delete "$udid" 2>/dev/null || true;fi
 fi
 rm -f "$envfile"
}
trap cleanup EXIT
GITHUB_ENV="$envfile" python3 scripts/ios-v8-simulator/select-device.py "$device"
# Only locally generated simulator selectors, from the pinned device script.
source "$envfile"; udid="$MIRA_UDID"; created="$MIRA_CREATED"
xcrun simctl boot "$udid" || xcrun simctl list devices booted | grep -F "$udid"
xcrun simctl bootstatus "$udid" -b
xcrun simctl list devices booted -j > "$report/booted-devices.json"
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); ids=[x["udid"] for xs in d["devices"].values() for x in xs if x.get("state")=="Booted"]; assert ids==[sys.argv[2]], f"Expected only exact simulator, got {ids}"' "$report/booted-devices.json" "$udid"
node scripts/ios-v8-simulator/server.mjs "$RUNNER_TEMP/native" 8765 "$report/server-media.jsonl" > "$report/server.log" 2>&1 &
server=$!
ready=0
for i in {1..30}; do if curl -fsS http://127.0.0.1:8765/ >/dev/null;then ready=1;break;fi;sleep 1;done
test "$ready" = 1
rc=0
python3 scripts/ios-v8-simulator/monitor.py --udid "$udid" --app "$RUNNER_TEMP/MiraDiag.app" --footprint "$RUNNER_TEMP/footprint" --device "$device" --out "$report" --seconds "$seconds" || rc=$?
python3 scripts/ios-v8-simulator/plot.py "$report" || true
exit "$rc"
