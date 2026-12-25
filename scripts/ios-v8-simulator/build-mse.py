"""Diagnostic-only fMP4 remux; no face/audio replacement or source modification."""
import hashlib,json,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1])
def run(*a):return subprocess.check_output(a,text=True)
def probe(p):return json.loads(run('ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)))
def packet(p,selector):return run('ffmpeg','-v','error','-i',str(p),'-map',selector,'-c','copy','-f','hash','-hash','sha256','-').strip()
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def codec(p):
    b=run('ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=extradata','-show_data','-of','json',str(p))
    d=json.loads(b)['streams'][0]['extradata'].splitlines()[1].split(':',1)[1].strip().split('  ')[0].replace(' ','')
    assert d[0:2]=='01',d
    return 'avc1.'+d[2:8]
reports=[]
for width in (270,1080):
    src=root/f'media-v8-{width}'/'neural-packs/v8/mira-2';out=src/'mse';out.mkdir(exist_ok=True)
    pack={}
    for name in ('say-intro-day','say-intro-night','say-rich-mira-joy-01','state-listen','state-night-listen','state-empathy','state-smile','state-night-smile'):
        inp=src/(name+'.mp4');dst=out/(name+'.mp4')
        b=probe(inp);v=next(x for x in b['streams'] if x['codec_type']=='video');audio=any(x['codec_type']=='audio' for x in b['streams'])
        duration=float(v['duration'])
        args=['ffmpeg','-v','error','-y','-i',str(inp)]
        if not audio:args+=['-f','lavfi','-t',f'{duration:.9f}','-i','anullsrc=r=48000:cl=mono']
        args+=['-map','0:v:0','-map','0:a:0' if audio else '1:a:0','-c:v','copy','-c:a','copy' if audio else 'aac']
        if not audio:args+=['-b:a','32k','-shortest']
        args+=['-movflags','+empty_moov+default_base_moof+frag_keyframe','-avoid_negative_ts','make_zero',str(dst)]
        subprocess.run(args,check=True)
        a=probe(dst);w=next(x for x in a['streams'] if x['codec_type']=='video');aa=next(x for x in a['streams'] if x['codec_type']=='audio')
        # fMP4 often omits nb_frames until count_frames; packet hash guarantees exact encoded video.
        assert (w['width'],w['height'],w['r_frame_rate'])==(width,width*16//9,'30/1')
        assert packet(inp,'0:v:0')==packet(dst,'0:v:0'),name
        assert aa['codec_name']=='aac' and aa['sample_rate']=='48000' and aa['channels']==1
        if audio:assert packet(inp,'0:a:0')==packet(dst,'0:a:0'),name
        pack[name]={'file':dst.name,'bytes':dst.stat().st_size,'duration':duration,'mediaDuration':float(a['format']['duration']),'videoCodec':codec(dst),'sourceSha256':sha(inp),'remuxSha256':sha(dst),'videoPacketSha256':packet(dst,'0:v:0'),'audioPacketSha256':packet(dst,'0:a:0') if audio else None,'syntheticSilenceOnly':not audio,'audioSourcePreserved':audio}
    codecs={x['videoCodec'] for x in pack.values()};assert len(codecs)==1,codecs
    output={'width':width,'height':width*16//9,'fps':30,'mime':f'video/mp4; codecs="{next(iter(codecs))},mp4a.40.2"','diagnosticOnly':True,'clips':pack}
    (out/'manifest.json').write_text(json.dumps(output,indent=2)+'\n'); reports.append(output)
(root/'mse-remux-proof.json').write_text(json.dumps(reports,indent=2)+'\n')
print(json.dumps([{'width':r['width'],'mime':r['mime'],'clips':len(r['clips'])} for r in reports]))
