#!/usr/bin/env python3
from pathlib import Path
from statistics import median
import json
p=Path(__file__).parent
ratings=json.loads((p/'ratings.json').read_text())
for model,m in ratings.items():
 s=json.loads((p/f'native-{model}.json').read_text())
 rows=s['rows']
 print(model, s['bytes'], round(median(x['ttft_ms'] for x in rows)), round(median(x['tokens_sec'] for x in rows),2),
    sum(x['grammar'] for x in m),sum(x['no_clear_russism'] for x in m),sum(x['relevance'] for x in m),sum(x['relevance']==2 and x['grammar']>=1 and x['no_clear_russism'] for x in m))
