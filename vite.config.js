import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

function offlineRelease() {
  let out;
  return {
    name: 'tykho-offline-release',
    apply: 'build',
    configResolved(config) { out = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      const digest = data => createHash('sha256').update(data).digest('hex');
      const html = await readFile(resolve(out, 'index.html'));
      const workerPath = resolve(out, 'sw.js');
      const worker = await readFile(workerPath, 'utf8');
      const manifest = await readFile(resolve(out, 'models/manifest.json'));
      // The application currently requests v=3; the cached response and its
      // fingerprint are tied to this worker release, not to that URL alone.
      const m = JSON.parse(manifest);
      const modelUrl = file => 'models/' + file + '?v=' + (m.files[file]?.sha256?.slice(0,12) ?? m.schemaVersion);
      const modelHashes = Object.fromEntries(Object.entries(m.files).map(([file, info])=>[modelUrl(file),info.sha256]));
      const defaultCharacter = m.characters.woman;
      const minimalModels = [m.room.file, m.room.lightmap.file, m.room.windowView?.file, m.interactionProps.file,
        defaultCharacter.file, defaultCharacter.outfits[defaultCharacter.default.outfit].file].filter(Boolean).map(modelUrl);
      const buildAssets = (await readdir(resolve(out, 'assets'), {recursive:true,withFileTypes:true}))
        .filter(entry => entry.isFile())
        .map(entry => (entry.parentPath ?? entry.path).slice(out.length + 1).replaceAll('\\','/') + '/' + entry.name);
      const release = {
        id: digest(Buffer.concat([html, manifest, Buffer.from(worker)])).slice(0,20),
        shellHash: digest(html),
        manifestHash: digest(manifest),
        minimalModels, modelHashes, buildAssets
      };
      await writeFile(workerPath, worker.replace('/* RELEASE */ null', JSON.stringify(release)));
    }
  };
}
export default defineConfig({base:'./',plugins:[react(),offlineRelease()],server:{host:'0.0.0.0'},build:{chunkSizeWarningLimit:1100}});
