// A local QA receipt identifies its tested source/media and exact served bundle.
// Local and hosted FFmpeg can produce distinct valid containers; the status
// page therefore labels this source-matched receipt as local, not live CI FPS.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ACTIVE_HEROINE,heroinePath} from '../shared/heroine-config.mjs';
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function heroineSourceFingerprint(root,config=ACTIVE_HEROINE){
 const paths=[`${config.assetRoot}/${heroinePath(config.manifest,config.id)}`,'shared/heroine-config.mjs','shared/heroine-dialogue-profile.mjs','shared/heroine-dialogue-text-uk.json','shared/heroine-signed-uk.json','preview/neural/heroine-signed-dialogue.mjs','preview/neural/heroine-runtime-profile.mjs','preview/neural/heroine-scenario-bank.mjs','preview/neural/listening-bytes.mjs','preview/neural/entry.js','preview/neural/heroine-conversation-options.mjs','scripts/build-video-mode.mjs','src/ai/rich-local-dialog.mjs',`public/voice/${config.voice.model}-q8.onnx`];
 const rows=await Promise.all(paths.map(async path=>[path,sha256(await readFile(join(root,path)))]));
 return sha256(JSON.stringify(rows));
}
