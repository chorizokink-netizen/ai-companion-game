"""Verify packaging against baseline and independently audited exact clip hashes."""
import argparse,csv,hashlib,json
from pathlib import Path
C=argparse.ArgumentParser()
C.add_argument('dist',type=Path);C.add_argument('proof',type=Path)
C.add_argument('--out',type=Path,required=True)
a=C.parse_args()
D=a.dist/'video-mode'; docs=a.proof
B=json.loads((docs/'base-packages.json').read_text())
R=json.loads((docs/'changes.json').read_text())
proof={(r['portrait'],r['id']):r for r in csv.DictReader((docs/'candidate-318.csv').open())}
def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
M=list(D.glob('media-mobile-540-*')); V=list(D.glob('media-r6-v3-*'))
assert len(M)==len(V)==1,(M,V)
out={'base':B['base'],'mobileReleaseFamily':M[0].name,'desktopReleaseFamily':V[0].name,'portraits':{},'mobileProofHashes':{},'identicalAAC':0}
for p in B['mobile']:
 mobile=M[0]/'neural-packs'/'v4'/p; desktop=V[0]/p
 d5=D/'media-r5'/'neural-packs'/'v4'/p
 d=desktop/'speech.json';m=mobile/'manifest.json'
 x=json.loads(d.read_text());y=json.loads(m.read_text());z=json.loads((d5/'manifest.json').read_text())
 dlen=d.stat().st_size; mlen=m.stat().st_size
 assert len(x['rows'])==len(y['phrases'])==53 and len(y['assets'])==len(z['assets'])==6
 for s,e in z['assets'].items():
  f=d5/e['file'];assert e['sha256']==digest(f) and e['bytes']==f.stat().st_size
  dlen+=e['bytes']
 for s,e in y['assets'].items():
  f=mobile/e['file'];assert e['sha256']==digest(f) and e['bytes']==f.stat().st_size
  mlen+=e['bytes']
 for row in x['rows']:
  i,f,vn,vh,an,ah=row
  pd=proof[p,i]; pi=p+'/'+i
  vs=desktop/f;ma=mobile/f;as_=vs.with_suffix('.m4a');am=ma.with_suffix('.m4a')
  me=next(q for q in y['phrases'] if q['id']==i)
  assert vh==digest(vs)==pd['video_sha256'] and vn==vs.stat().st_size==int(pd['video_bytes']), pi
  assert ah==digest(as_)==digest(am)==pd['aac_sha256'] and an==as_.stat().st_size==am.stat().st_size==int(pd['aac_bytes']),pi
  assert me['sha256']==digest(ma) and me['bytes']==ma.stat().st_size
  if pi in R:
   out['mobileProofHashes'][pi]=me['sha256']
   assert me['sha256']==R[pi]['mobileSha256'],pi
  out['identicalAAC']+=1
  dlen+=vn+an;mlen+=me['bytes']+an
 assert dlen<=B['desktop'][p]['bytes'],(p,'desktop',dlen,B['desktop'][p]['bytes'])
 assert mlen<=B['mobile'][p]['bytes'],(p,'mobile',mlen,B['mobile'][p]['bytes'])
 out['portraits'][p]={'desktopPackageBytes':dlen,'mobilePackageBytes':mlen,'desktopManifestSha256':digest(d),'mobileManifestSha256':digest(m),
                      'desktopReductionBytes':B['desktop'][p]['bytes']-dlen,'mobileReductionBytes':B['mobile'][p]['bytes']-mlen}
assert out['identicalAAC']==318 and len(out['mobileProofHashes'])==len(R)
a.out.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out['portraits'],ensure_ascii=False))
