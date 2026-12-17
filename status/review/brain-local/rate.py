#!/usr/bin/env python3
"""Materialize the recorded, manual single-reviewer ratings."""
import json
from pathlib import Path
p=Path(__file__).parent
# (grammar 0 invalid, 1 understandable with issue, 2 natural;
# no clear Russianism 0 no, 1 yes; relevance 0 missed, 1 partial, 2 answered)
scores={
'qwen25-05':[(0,1,1,'Я мені чуєш'),(0,1,0,'echoes instruction; відповіжу; incomplete'),(1,1,0,'role reversal; incoherent'),(1,1,0,'no joke; співрозмовити'),(0,1,0,'звіслюся; reverses question'),(0,1,0,'repeats system prompt and stops mid-word'),(2,1,0,'only echoes user'),(0,1,0,'Я вирощуються; misses both facts'),(2,1,0,'generic greeting, ignores tiredness'),(0,0,0,'вдохновлення; incomplete list'),(2,1,0,'verbatim echo'),(0,0,0,'endorses the calque на протязі with a misspelling'),(0,1,0,'incoherent food suggestion'),(0,1,0,'інші інформації; misses prior context'),(0,1,0,'incomplete and not a farewell')],
'qwen25-15':[(0,1,1,'Я мені можу'),(1,1,1,'спасибки; colloquial register; does not answer how'),(2,1,0,'verbatim echo'),(0,1,0,'людям про їхнього жарту; no joke'),(0,1,1,'зiйdraє; fabricates a day'),(1,1,0,'echoes system prompt and stops mid-answer'),(0,1,0,'Я зрозуміває'),(2,1,1,'two facts present but misattributes basil to itself'),(2,1,0,'copies unrelated platform instruction'),(1,1,0,'попрощати вас; incomplete, no activity'),(2,1,0,'role-reversed echo, not listening'),(1,1,0,'rejects phrase but gives incorrect corrections'),(2,1,1,'recognizes ingredients but no suggestion'),(1,1,1,'mentions thunder but reverses roles'),(2,1,2,'clear farewell')],
'qwen3-06':[(2,1,0,'verbatim echo'),(1,1,0,'repeats question; inappropriate Покінь'),(2,1,0,'verbatim echo'),(0,1,0,'потрішає; no joke'),(0,1,0,'conditional loop'),(0,1,0,'role reversal and зіткнувся з щось'),(2,1,0,'verbatim echo plus instruction'),(2,1,1,'both facts but misattributes them to itself'),(0,1,0,'Я відчуваються'),(0,1,1,'unusable phrasing after the appropriate setup'),(1,1,0,'echoes and adds an irrelevant instruction'),(1,0,0,'endorses the calque and mistakes it for nature'),(0,1,0,'хлід, no suggestion'),(1,1,1,'mentions thunder but misattributes fear'),(1,1,1,'farewell is present but echoes with a gender error')],
'gemma3-1':[(2,1,2,'answers directly'),(1,1,1,'garbled unrelated closing question'),(1,1,2,'some awkward phrasing; responds empathetically'),(1,1,1,'на пошуку; awkward construction and nonsensical punchline, not a confirmed russism'),(2,1,1,'fabricates a day as if real'),(2,1,1,'congratulates, then redirects praise to itself'),(2,1,1,'supportive but assumes gender and readiness; too long'),(2,1,1,'uses both facts but mocks choice and trails off'),(2,1,1,'recognizes fatigue but abruptly centers itself'),(1,1,1,'suggests activities, but самотливості and abrupt farewell'),(1,1,2,'listens without advice; imperfect phrasing'),(0,1,0,'погтівіть; wrong correction; ends mid-phrase'),(1,1,1,'says dessert but no actionable recipe; strange ending'),(2,1,2,'correctly recalls thunder'),(2,1,2,'clear farewell; справимося is a standard Ukrainian verb form')]
}
out={}
for model,rows in scores.items():
    source=json.loads((p/f'native-{model}.json').read_text())
    assert len(source['rows'])==len(rows)==15
    out[model]=[dict(id=r['id'],grammar=g,no_clear_russism=bool(n),relevance=t,note=note) for r,(g,n,t,note) in zip(source['rows'],rows)]
(p/'ratings.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
