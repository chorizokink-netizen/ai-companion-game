import csv,html,pathlib,sys
d=pathlib.Path(sys.argv[1]);p=d/'memory.csv'
if not p.exists():sys.exit(0)
rows=list(csv.DictReader(p.open()))
if not rows:sys.exit(0)
t0=float(rows[0]['unix_ms']); ts=[(float(x['unix_ms'])-t0)/1000 for x in rows]
ys=[float(x['physical_footprint_bytes'])/1e6 for x in rows];rs=[float(x['RSS_bytes'])/1e6 for x in rows]
mx=max(max(ys),max(rs),1);mt=max(ts[-1],1)
def line(a):return ' '.join(f'{60+850*t/mt:.2f},{365-300*y/mx:.2f}' for t,y in zip(ts,a))
s=f'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="420" viewBox="0 0 960 420"><rect width="100%" height="100%" fill="white"/><text x="60" y="28" font-size="17">iOS Simulator process footprints (MB, not Linux PSS)</text><path d="M60 60 V365 H910" stroke="#333" fill="none"/><text x="10" y="65" font-size="12">{mx:.1f}</text><text x="15" y="365" font-size="12">0</text><text x="870" y="390" font-size="12">{mt:.1f}s</text><polyline points="{line(ys)}" stroke="#1268bc" stroke-width="2" fill="none"/><polyline points="{line(rs)}" stroke="#e86b29" stroke-width="1.5" fill="none"/><text x="60" y="405" fill="#1268bc">physical footprint</text><text x="260" y="405" fill="#e86b29">RSS (may double-count)</text></svg>'
(d/'memory.svg').write_text(s)

import json
summary_path=d/'summary.json'
if summary_path.exists():
 summary=json.loads(summary_path.read_text())
 result=summary.get('result') or {}
 windows=result.get('fpsWindows') or []
 if windows:
  duration=windows[-1]['end']; maximum=max(33,max(x['fps'] for x in windows))
  points=' '.join(f"{60+850*x['end']/duration:.2f},{365-300*x['fps']/maximum:.2f}" for x in windows)
  target=365-300*30/maximum
  (d/'fps.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="420" viewBox="0 0 960 420"><rect width="100%" height="100%" fill="white"/><text x="60" y="30" font-size="17">Native presented frames per second (10-second windows)</text><path d="M60 60 V365 H910" stroke="#333" fill="none"/><path d="M60 {target:.2f} H910" stroke="#009950" stroke-dasharray="5 5"/><text x="12" y="{target:.2f}" font-size="12">30</text><text x="20" y="365" font-size="12">0</text><polyline points="{points}" stroke="#1268bc" stroke-width="2" fill="none"/><text x="835" y="390">{duration:.1f}s</text></svg>')
