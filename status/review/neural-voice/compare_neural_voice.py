#!/usr/bin/env python3
"""Pair independent actual-audio CTC + visual mouth measurements across exact package versions."""
import argparse
import collections
import json
import statistics
import unicodedata
from pathlib import Path


TARGETS = 'мпбуо'

def r(value):
    return round(value, 3) if value is not None else None


def med(values):
    return r(statistics.median(values)) if values else None


def quality(event):
    if event['letter'] in 'мпб':
        return event['minGapToMouthWidth']
    quiet=event['quietWidthReference']
    return event['minWidthToInterocular']/quiet if quiet else None


def metrics(events):
    ds=[e['newMinusBaseline'] for e in events if e['newMinusBaseline'] is not None]
    return {
        'pairedEvents':len(events),
        'baselineProxyPass':sum(e['baselineProxyPass'] for e in events),
        'newProxyPass':sum(e['newProxyPass'] for e in events),
        'pairedGeometryEvents':len(ds),
        'medianBaselineGeometry':med([e['baselineGeometry'] for e in events if e['newMinusBaseline'] is not None]),
        'medianNewGeometry':med([e['newGeometry'] for e in events if e['newMinusBaseline'] is not None]),
        'medianNewMinusBaseline':med(ds),
        'improvedByAtLeast0_005':sum(x<=-.005 for x in ds),
        'worsenedByAtLeast0_005':sum(x>=.005 for x in ds),
    }


def compact(text):
    return ''.join(ch for ch in unicodedata.normalize('NFC',text.lower()) if ch.isalpha())


def suffix_screen(row):
    # Greedy CTC terminal orthography is a guardrail, not a cut detector by itself.
    t=compact(row['text'])
    g=compact(row.get('ctc',{}).get('greedy',''))
    n=min(3,len(t))
    return bool(n and t[-n:]==g[-n:])


def compare(old,new):
    pre={(row['portraitId'],row['file']):row for row in old['clips']}
    pair=[]; changed=[]; same=[]; onset=[]; suffix=[]; new_count=len(new['clips']); skip=collections.Counter()
    for row in new['clips']:
        k=(row['portraitId'],row['file'])
        a=pre.get(k)
        if not a:
            skip['newWithoutSource']+=1
            continue
        if a['sha256']==row['sha256']:
            same.append('/'.join(k))
            continue
        changed.append('/'.join(k))
        if not row['voiced']: continue
        if a['text']!=row['text']:
            skip['transcriptChanged']+=1
            continue
        if a.get('speechStartMs') is not None and row.get('speechStartMs') is not None:
            v0=a['speechStartMs']-a['videoStartMs']
            v1=row['speechStartMs']-row['videoStartMs']
            onset.append(dict(clip='/'.join(k),baselineMs=r(v0),newMs=r(v1),newMinusBaselineMs=r(v1-v0)))
        if 'ctc' in a and 'ctc' in row:
            suffix.append(dict(clip='/'.join(k),baselineExactSuffix=suffix_screen(a),newExactSuffix=suffix_screen(row)))
        before={(e['textIndex'],e['letter']):e for e in a.get('targetGraphemeGeometry',[])}
        for e in row.get('targetGraphemeGeometry',[]):
            p=before.get((e['textIndex'],e['letter']))
            if not p:
                skip['missingBaselineEvent']+=1
                continue
            if not (e['confidenceGate'] and p['confidenceGate']):
                skip['confidenceGateNotMetBoth']+=1
                continue
            q0,q1=quality(p),quality(e)
            pair.append(dict(portrait=k[0],file=k[1],letter=e['letter'],textIndex=e['textIndex'],
                baselineEmissionMs=p['peakMs'],newEmissionMs=e['peakMs'],
                baselinePosterior=p['peakPosterior'],newPosterior=e['peakPosterior'],
                baselineProxyPass=p['proxyPass'],newProxyPass=e['proxyPass'],
                baselineGeometry=r(q0),newGeometry=r(q1),newMinusBaseline=r(q1-q0) if q1 is not None and q0 is not None else None))
    groups={c:metrics([e for e in pair if e['letter']==c]) for c in TARGETS}
    geomPass=sum(e['baselineProxyPass'] for e in pair),sum(e['newProxyPass'] for e in pair)
    return dict(
        scope=dict(baselineFiles=len(old['clips']),newFiles=new_count,byteIdentical=len(same),
                   changed=len(changed),changedClips=changed,nonComparable=skip,
                   perPortrait={p:dict(byLetter={c:metrics([e for e in pair if e['portrait']==p and e['letter']==c]) for c in TARGETS})
                                for p in sorted({e['portrait'] for e in pair})}),
        method=dict(source='Both timelines use independent Ukrainian XLSR CTC on the respective decoded audio.',
                    gate='Match portrait/file/transcript/grapheme occurrence; require CER <= .30 and posterior >= .15 in both.',
                    geometry='Among video frames within +/-40 ms of the approximate CTC emission, find minimum geometry. For м/п/б use inner gap / lip width; for у/о use lip width / quiet reference. Lower is directionally favorable for this screen, not proof of correct articulation.',
                    timing='±40ms is the search window, not a measured phonetic lag; video is 25fps and CTC acoustic centers use 20ms frames.',
                    unchanged='Byte-identical clips omitted from comparison; each package still passes per-clip hash check during the audit.'),
        startup=dict(audited=len(onset),
                     baselineRangeMs=[min(x['baselineMs'] for x in onset),max(x['baselineMs'] for x in onset)] if onset else None,
                     newRangeMs=[min(x['newMs'] for x in onset),max(x['newMs'] for x in onset)] if onset else None,
                     worstRegressions=[x for x in sorted(onset,key=lambda x:-x['newMinusBaselineMs']) if x['newMinusBaselineMs']>150],
                     allVoicedOnsets=onset),
        terminalGreedyOrthography=dict(audited=len(suffix),definition='Last up to 3 characters in unconstrained CTC greedy output compared to expected, ignoring punctuation and spaces. Not a word-cut decision.',
                            baselineMatches=sum(x['baselineExactSuffix'] for x in suffix),
                            newMatches=sum(x['newExactSuffix'] for x in suffix),
                            baselineOnlyMatches=[x['clip'] for x in suffix if x['baselineExactSuffix'] and not x['newExactSuffix']],
                            newOnlyMatches=[x['clip'] for x in suffix if x['newExactSuffix'] and not x['baselineExactSuffix']]),
        baseline=old['summary'],new=new['summary'],bothConfidenceGated=len(pair),
        pairedTotalProxyPass={'baseline':geomPass[0],'new':geomPass[1]},
        pairedPerLetter=groups,pairedEvents=pair)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline',type=Path); parser.add_argument('new',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    ns=parser.parse_args()
    base=json.loads(ns.baseline.read_text(encoding='utf-8-sig'))
    new=json.loads(ns.new.read_text(encoding='utf-8-sig'))
    result=compare(base,new)
    ns.out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:result[k] for k in ('bothConfidenceGated','pairedTotalProxyPass','pairedPerLetter')},ensure_ascii=False))


if __name__=='__main__':
    main()
