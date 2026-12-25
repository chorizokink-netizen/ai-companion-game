#!/usr/bin/env python3
"""Read-only technical inspection of review clips (not an intake or AV attestation)."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from fractions import Fraction


def run(cmd):
    return subprocess.check_output(cmd, stderr=subprocess.PIPE)


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def probe(path):
    return json.loads(run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)]))


def packet_hashes(path):
    j=json.loads(run(['ffprobe','-v','error','-select_streams','a:0','-show_packets','-show_data_hash','sha256','-show_entries','packet=data_hash','-of','json',str(path)]))
    return [p.get('data_hash') for p in j.get('packets',[])]


def pcm(path):
    data=run(['ffmpeg','-hide_banner','-v','error','-xerror','-i',str(path),'-map','0:a:0','-vn','-c:a','pcm_f32le','-f','f32le','-'])
    return len(data)//4,hashlib.sha256(data).hexdigest()


def inspect(path):
    j=probe(path)
    videos=[s for s in j['streams'] if s['codec_type']=='video']; audios=[s for s in j['streams'] if s['codec_type']=='audio']
    if len(videos)!=1: raise ValueError(f"{path.name}: expected exactly one video track")
    v=videos[0]
    frame_lines=run(['ffmpeg','-hide_banner','-v','error','-xerror','-threads','2','-i',str(path),'-map','0:v:0','-vf','scale=72:128','-an','-fps_mode','passthrough','-threads','1','-f','framemd5','-']).decode().splitlines()
    hashes=[line.rsplit(',',1)[1].strip() for line in frame_lines if line and not line.startswith('#')]
    duration=float(v.get('duration',j['format']['duration']))
    d={'file':path.name,'bytes':path.stat().st_size,'sha256':digest(path),
       'video':{'codec':v['codec_name'],'width':v['width'],'height':v['height'],'pixelFormat':v.get('pix_fmt'),'sampleAspectRatio':v.get('sample_aspect_ratio'),
                'fps':v.get('avg_frame_rate'),'rFrameRate':v.get('r_frame_rate'),'durationSeconds':duration,
                'decodedFrameCount':len(hashes),'uniqueFramesAt72x128':len(set(hashes))},
       'audioTracks':len(audios),'audio':[],
       'containerDurationSeconds':float(j['format']['duration']),
       'meetsReviewDimensionsDuration':(v['width'],v['height'])==(1080,1920) and 3<=duration<=6,
       'hasNonidenticalFrames':len(set(hashes))>1}
    for a in audios:
        d['audio'].append({'codec':a['codec_name'],'sampleRate':a.get('sample_rate'),'channels':a.get('channels'),'durationSeconds':float(a.get('duration',j['format']['duration']))})
    if len(audios)==1:
        d['audio'][0]['decodedSamples'],d['audio'][0]['decodedPcmSha256']=pcm(path)
        d['audio'][0]['packetCount']=len(packet_hashes(path))
    return d


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('clips',nargs='+',type=Path)
    parser.add_argument('--signed-audio',type=Path,help='Optional audio-only reference for intro-day')
    parser.add_argument('--speech-name',default='speech.mp4')
    args=parser.parse_args()
    clips=[inspect(path) for path in args.clips]
    signed=None
    if args.signed_audio:
        path=args.signed_audio
        packets=packet_hashes(path)
        samples,hash_=pcm(path)
        signed={'referenceSha256':digest(path),'referencePacketCount':len(packets),'referenceDecodedSamples':samples,'referenceDecodedPcmSha256':hash_}
        for path_,z in zip(args.clips,clips):
            if z['file']!=args.speech_name or z['audioTracks']!=1:continue
            actual=packet_hashes(path_); actualSamples,actualHash=pcm(path_)
            z['signedAudioComparison']={'exactPacketHashSequence':actual==packets,'exactDecodedPCM':actualSamples==samples and actualHash==hash_,
                'referenceSequenceIsPrefix':actual[:len(packets)]==packets}
    print(json.dumps({'schema':1,'stage':'review-only','physicalDevice':False,'fullHumanAVAttestation':False,
        'method':'ffprobe stream/container metadata; ffmpeg full decode 72x128 framemd5 for nonidentity, not natural motion or lip-sync proof',
        'signedAudio':signed,'clips':clips},ensure_ascii=False,indent=2))


if __name__=='__main__':main()
