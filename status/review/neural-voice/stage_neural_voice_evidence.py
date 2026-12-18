#!/usr/bin/env python3
"""Stage status/review/neural-voice evidence from two raw audit runs."""
import argparse
import collections
import hashlib
import json
from pathlib import Path
import shutil
import sys

# The bundled embeddable Python uses an isolated ._pth; permit sibling audit modules.
sys.path.insert(0,str(Path(__file__).resolve().parent))
from audit_neural_voice import summary
from compare_neural_voice import compare


def json_write(path, data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def compact(path, ref, out):
    payload=json.loads(path.read_bytes())
    payload['summary']=summary(payload['clips'])
    payload['sourceRef']=ref
    payload['rawAuditSha256']=hashlib.sha256(path.read_bytes()).hexdigest()
    for c in payload['clips']:
        c.pop('mouthSeries', None)
        if 'ctc' in c:
            c['ctc'].pop('letters', None)
    if len(payload['clips'])!=174 or any(
        c!=29 for c in collections.Counter(x['portraitId'] for x in payload['clips']).values()
    ):
        raise ValueError(f'expected exactly 6 x 29 reviewed clips: {path}')
    json_write(out,payload)
    return payload


def ship_memo(path,template,old,new,result,digest):
    def rng(v): return '–'.join(f'{x:g}' for x in v)
    v0,v1=old['summary'],new['summary']
    assets=new['manifestSnapshots']
    rows=[
      f"Знято з готових MP4. V3 підтверджено набором із 6 маніфестів: SHA-256 `{digest}`.",
      '',
      '| Вимір | HD V2 | HD V3 |',
      '|---|---:|---:|',
      f"| Кліпи (із мовленням) | {v0['files']} ({v0['voiced']}) | {v1['files']} ({v1['voiced']}) |",
      f"| Максимальна різниця стартових PTS, мс | {v0['maxStartSkewMs']:g} | {v1['maxStartSkewMs']:g} |",
      f"| Кінець AAC мінус кінець відео, мс | {rng(v0['audioEndMinusVideoEndRangeMs'])} | {rng(v1['audioEndMinusVideoEndRangeMs'])} |",
      f"| Початок чутного мовлення від початку кліпу, мс | {rng(v0['voicedSpeechStartRangesMs'])} | {rng(v1['voicedSpeechStartRangesMs'])} |",
      f"| Тихий запас до кінця відео, мс | {rng(v0['voicedQuietTailRangesMs'])} | {rng(v1['voicedQuietTailRangesMs'])} |",
      f"| Кліпи з ризиком обрізаного хвоста за RMS | {v0['tailFlagsBelow40ms']} | {v1['tailFlagsBelow40ms']} |",
      f"| Перевірені кадри з мовленням | {v0['geometryFrames']}/{v0['voicedVideoFrames']} | {v1['geometryFrames']}/{v1['voicedVideoFrames']} |",
      '',
      f"Найбільший пакет V3 з маніфестом: {max(x['totalBytes'] for x in assets.values()):,} байтів.".replace(',',' '),
      '',
      '| Літера | Порівнюваних входжень | Поріг V2 | Поріг V3 | Медіана зміни розміру¹ |',
      '|---|---:|---:|---:|---:|'
    ]
    for c,x in result['pairedPerLetter'].items():
        med=x['medianNewMinusBaseline']
        deltas=f'{med:+.3f}' if med is not None else '—'
        rows.append(f"| {c} | {x['pairedEvents']} | {x['baselineProxyPass']} | {x['newProxyPass']} | {deltas} |")
    p=result['pairedTotalProxyPass']
    rows += ['',f"Разом: {p['baseline']} → {p['new']} із {result['bothConfidenceGated']} пар за орієнтовним порогом. ¹Негативна зміна означає менший просвіт (м/п/б) або меншу відносну ширину (у/о) у вікні перевірки, не точну фонетичну оцінку.",'']
    heading,rest=template.split('\n',1)
    start='<!-- generated audit snapshot: start -->'
    end='<!-- generated audit snapshot: end -->'
    if start in rest: rest=rest.split(start,1)[0]+rest.split(end,1)[1]
    path.write_text(heading+'\n\n'+start+'\n'+'\n'.join(rows)+'\n'+end+'\n'+rest.lstrip('\n'),encoding='utf-8')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline',type=Path);parser.add_argument('new',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--baseline-ref',required=True)
    parser.add_argument('--new-ref',help='Optional release commit; defaults to a digest of the manifest set')
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    old=compact(args.baseline,args.baseline_ref,args.out/'lipsync-v2.json')
    j=json.loads(args.new.read_bytes())
    manifests=j['manifestSnapshots']
    if len(manifests)!=6: raise ValueError('expected six audited package manifests')
    wire=''.join(f"{pid}:{manifests[pid]['sha256']}\n" for pid in sorted(manifests))
    digest=hashlib.sha256(wire.encode()).hexdigest()
    new=compact(args.new,args.new_ref or f'manifest-set-sha256:{digest}',args.out/'lipsync-v3.json')
    result=compare(old,new)
    json_write(args.out/'lipsync-paired.json',result)
    for name in ('audit_neural_voice.py','compare_neural_voice.py','stage_neural_voice_evidence.py'):
        shutil.copyfile(Path(__file__).with_name(name),args.out/name)
    memo=Path(__file__).with_name('LIPSYNC-AUDIT.md').read_text(encoding='utf-8-sig')
    ship_memo(args.out/'LIPSYNC-AUDIT.md',memo,old,new,result,digest)
    print(json.dumps({k:result[k] for k in (
        'baseline','new','bothConfidenceGated','pairedTotalProxyPass','pairedPerLetter','terminalGreedyOrthography')
    },ensure_ascii=False))


if __name__=='__main__':
    main()
