import { execFile } from 'node:child_process';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {callSttPrompt} from './stt-hints.mjs';

const exec = promisify(execFile);
const HZ=16_000, MAX_PCM_BYTES=HZ*2*20, MAX_WAV_BYTES=MAX_PCM_BYTES+4096, MAX_OUTPUT=8192;
const error = (status,code) => Object.assign(new Error(code),{status,code});
const invalid = () => error(400,'INVALID_AUDIO');

export function normalizedWav(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 44 || bytes.length > MAX_WAV_BYTES ||
      bytes.toString('ascii',0,4)!=='RIFF' || bytes.readUInt32LE(4)!==bytes.length-8 ||
      bytes.toString('ascii',8,12)!=='WAVE') throw invalid();
  let fmt=false, pcm;
  for (let offset=12;offset<bytes.length;) {
    if (offset+8>bytes.length) throw invalid();
    const kind=bytes.toString('ascii',offset,offset+4), size=bytes.readUInt32LE(offset+4);
    const start=offset+8, end=start+size;
    offset=end+(size&1);
    if (offset>bytes.length) throw invalid();
    if (kind==='fmt ') {
      if (fmt || size<16 || bytes.readUInt16LE(start)!==1 || bytes.readUInt16LE(start+2)!==1 ||
          bytes.readUInt32LE(start+4)!==HZ || bytes.readUInt32LE(start+8)!==HZ*2 ||
          bytes.readUInt16LE(start+12)!==2 || bytes.readUInt16LE(start+14)!==16) throw invalid();
      fmt=true;
    } else if (kind==='data') {
      if (!fmt || pcm || !size || size%2) throw invalid();
      if (size>MAX_PCM_BYTES) throw error(413,'AUDIO_TOO_LARGE');
      pcm=bytes.subarray(start,end);
    }
  }
  if (!fmt || !pcm) throw invalid();
  // Give the native decoder a single canonical header, not browser-supplied metadata.
  const wav=Buffer.alloc(44+pcm.length);
  wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(HZ,24);wav.writeUInt32LE(HZ*2,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
  return wav;
}

async function readBounded(stream,max,{request=false}={}) {
  const size=stream.headers?.['content-length'];
  if (Number(size)>max) {stream.resume();throw error(413,'AUDIO_TOO_LARGE');}
  const chunks=[];
  let total=0;
  for await (const chunk of request?stream.iterator({destroyOnReturn:false}):stream) {
    total+=chunk.length;
    if (total>max) {
      if (request) { stream.resume();throw error(413,'AUDIO_TOO_LARGE'); }
      throw error(503,'TRANSCRIPTION_UNAVAILABLE');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,total);
}

const localEndpoint = (value) => {
  const u=new URL(value);
  if (!['127.0.0.1','[::1]','localhost'].includes(u.hostname) || u.protocol!=='http:' ||
      !u.port || u.username || u.password || u.search || u.hash || u.pathname!=='/') {
    throw new Error('CALL_WHISPER_URL must be a loopback HTTP origin with an explicit port');
  }
  return new URL('/inference',u);
};
const cleanTranscript=(value) => typeof value==='string'
  ? value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/(?:\[[^\]]{0,80}\]|\([^)]{0,80}\))\s*$/u,'').replace(/\s+/g,' ').trim().slice(0,1200)
  : '';

export function createCallTranscriber({env = process.env,fetchImpl = fetch,execImpl = exec}={}) {
  const upstream=env.CALL_WHISPER_URL?.trim();
  const executable=env.CALL_WHISPER_EXECUTABLE?.trim(), model=env.CALL_WHISPER_MODEL?.trim();
  const endpoint=upstream?localEndpoint(upstream):null;
  if (!endpoint && Boolean(executable)!==Boolean(model)) throw new Error('Configure both CALL_WHISPER_EXECUTABLE and CALL_WHISPER_MODEL');
  if (!endpoint && !executable) return null;
  const threads=Number(env.CALL_WHISPER_THREADS||4);
  if (!Number.isInteger(threads) || threads<1 || threads>16) throw new Error('CALL_WHISPER_THREADS must be between 1 and 16');
  const hintsEnabled=env.CALL_WHISPER_HINTS!=='0';
  return async (wav,{signal,facts}={})=>{
    const timeout=AbortSignal.timeout(10_000);
    const bounded=signal?AbortSignal.any([signal,timeout]):timeout;
    if (endpoint) {
      const form=new FormData();
      form.append('file',new Blob([wav],{type:'audio/wav'}),'utterance.wav');
      form.append('language','uk');form.append('response_format','json');
      // Each uploaded turn belongs to one isolated capture, not the last caller's audio.
      form.append('no_context','true');
      // whisper.cpp's multipart field maps to whisper_full_params.initial_prompt.
      // Send it even when disabled so no previous caller's hint can carry over.
      form.append('prompt',hintsEnabled?callSttPrompt(facts):'');
      form.append('beam_size','1');form.append('best_of','1');
      form.append('temperature','0');form.append('temperature_inc','0');
      const response=await fetchImpl(endpoint,{method:'POST',body:form,signal:bounded,redirect:'error'});
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw error(503,'TRANSCRIPTION_UNAVAILABLE');
      }
      const result=JSON.parse((await readBounded(response.body,MAX_OUTPUT)).toString('utf8'));
      if (typeof result.text!=='string') throw error(503,'TRANSCRIPTION_UNAVAILABLE');
      return cleanTranscript(result.text);
    }
    const dir=await mkdtemp(join(tmpdir(),'quiet-whisper-'));
    try {
      const input=join(dir,'utterance.wav'), output=join(dir,'transcript');
      await writeFile(input,wav,{mode:0o600,signal:bounded});
      await execImpl(executable,['-m',model,'-f',input,'-l','uk','-t',String(threads),'-nt','-nf','-bs','1','-bo','1',...(hintsEnabled?['--prompt',callSttPrompt()]:[]),'-otxt','-of',output],{
        cwd:dir,signal:bounded,windowsHide:true,maxBuffer:64*1024,
      });
      const result=await readFile(output+'.txt',{encoding:'utf8',signal:bounded});
      if (Buffer.byteLength(result)>MAX_OUTPUT) throw error(503,'TRANSCRIPTION_UNAVAILABLE');
      return cleanTranscript(result);
    } finally { await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:30}); }
  };
}

export function callTranscriptionRoute(transcribe, perMinute, factsForRequest=()=>[]) {
  let starts=[], active=false;
  return async function(req,res,send) {
    if (req.method!=='POST') return send(405,{error:'METHOD_NOT_ALLOWED'});
    if (!transcribe) {req.resume();return send(503,{error:'TRANSCRIPTION_UNAVAILABLE'});}
    if (!/^audio\/wav(?:\s*;|$)/i.test(req.headers['content-type']??'')) {
      req.resume();return send(415,{error:'WAV_REQUIRED'});
    }
    const now=Date.now();
    starts=starts.filter(t=>now-t<60_000);
    if (active || starts.length>=perMinute) {req.resume();return send(429,{error:'TRY_AGAIN_LATER'},{'retry-after':'1'});}
    starts.push(now);active=true;
    const controller=new AbortController();
    const disconnect=()=>controller.abort();
    res.once('close',disconnect);
    try {
      const wav=normalizedWav(await readBounded(req,MAX_WAV_BYTES,{request:true}));
      const transcript=await transcribe(wav,{signal:controller.signal,facts:factsForRequest(req)});
      if (!controller.signal.aborted) return send(200,{transcript:cleanTranscript(transcript)});
    } catch (e) {
      if (!controller.signal.aborted) {
        const status=[400,413].includes(e.status)?e.status:503;
        return send(status,{error:status===503?'TRANSCRIPTION_UNAVAILABLE':e.code});
      }
    } finally {res.off('close',disconnect);active=false;}
  };
}

