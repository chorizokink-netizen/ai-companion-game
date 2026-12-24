"""Conservative coverage checks for the native physical-footprint gate."""
from statistics import median

def attributed(sample):
    return (any('WebKit.WebContent' in x['path'] for x in sample['processes']) and
            any('/MiraDiag.app/MiraDiag' in x['path'] for x in sample['processes']))

def full_call_peak(pre, window, answer_ms, result_ms):
    baseline=median([s['physical'] for s in pre]) if pre else None
    peak=max((s['physical'] for s in window), default=None)
    delta=peak-baseline if baseline is not None and peak is not None else None
    reason=''
    if answer_ms is None or result_ms is None:
        reason='missing answer or result timestamp'
    elif len(pre)<4 or pre[-1]['t']-pre[0]['t']<1500 or answer_ms-pre[-1]['t']>2000:
        reason='inadequate pre-answer coverage'
    elif not all(attributed(s) for s in pre):
        reason='pre-answer process attribution missing'
    elif not window or window[0]['t']-answer_ms>2000 or result_ms-window[-1]['t']>2000:
        reason='sampling misses call boundary'
    elif any(b['t']-a['t']>3000 for a,b in zip(window,window[1:])):
        reason='sampling gap over 3 seconds'
    elif not all(attributed(s) for s in window):
        reason='full call process attribution missing'
    return dict(valid=not reason, reason=reason, baselineBytes=baseline, peakBytes=peak,
                peakDeltaBytes=delta, sampleCount=len(window))
