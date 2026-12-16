import {Document,NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions';
import {copyToDocument,prune} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export async function splitRuntimeGrooms(directory,manifest,digest){
  await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder
  });
  const compression={
    method:EXTMeshoptCompression.EncoderMethod.QUANTIZE
  };
  async function save(document,file){
    const data=await io.writeBinary(document);
    await writeFile(resolve(directory,file),data);
    manifest.files[file]={...manifest.files[file],bytes:data.length,sha256:digest(data)};
  }
  for(const [gender,spec] of Object.entries(manifest.characters)){
    if(!spec.runtimeHair)continue;
    const source=await io.readBinary(await readFile(resolve(directory,spec.file)));
    const root=source.getRoot();
    const mount=root.listNodes().find(n=>n.getName()===spec.runtimeHair);
    if(!mount)throw Error('Missing runtime hair mount: '+gender);
    // The fitted outfit is always fetched independently, including the
    // default. The bundled copy is removed by the runtime anyway.
    const bundledOutfit=spec.outfits[spec.default.outfit].mesh;
    root.listNodes().find(n=>n.getName()===bundledOutfit)?.dispose();
    const stem=spec.file.replace(/\.glb$/,'');
    for(const [id,style] of Object.entries(spec.hairStyles)){
      const trim=mount.listChildren().find(n=>n.getName()===style.mesh);
      if(!trim?.getMesh())throw Error('Missing runtime groom '+gender+'/'+id);
      if(id===spec.default.hair)continue;
      if(trim.getSkin())throw Error('Expected head-mounted groom: '+style.mesh);
      const separate=new Document();
      const mesh=copyToDocument(separate,source,[trim]).get(trim);
      separate.createScene().addChild(mesh);
      // Compression lives on the document, not the copied mesh. Preserve
      // the mobile budget for each independently fetched groom.
      (separate.getRoot().listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
        ??separate.createExtension(EXTMeshoptCompression)).setRequired(true).setEncoderOptions(compression);
      const file=`${stem}-groom-${id}.glb`;
      await save(separate,file);
      style.file=file;
      trim.dispose();
    }
    await source.transform(prune({keepAttributes:true,keepSolidTextures:true,keepLeaves:true}));
    root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
      ?.setEncoderOptions(compression);
    await save(source,spec.file);
  }
}
