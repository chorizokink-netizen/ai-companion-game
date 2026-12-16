import {Group,Skeleton} from 'three';

function resources(root) {
  const disposable=new Set();
  root.traverse(node=>{
    if(node.geometry)disposable.add(node.geometry);
    if(node.skeleton)disposable.add(node.skeleton);
    for(const material of [node.material].flat()){
      if(!material)continue;
      disposable.add(material);
      for(const value of Object.values(material))if(value?.isTexture)disposable.add(value);
    }
  });
  return disposable;
}
function dispose(items){for(const item of items)item.dispose();}
function sameBind(a,b){
  return a.elements.every((item,i)=>Math.abs(item-b.elements[i])<.001);
}

// Adopt only the clothing meshes. The live skeleton, canvas, and call stay put.
export function createCallOutfitStage({scene,armature,load}) {
  let epoch=0,active,disposed=false;
  function detach(){
    if(!active)return;
    for(const [object,wasVisible] of active.hidden)object.visible=wasVisible;
    active.group.removeFromParent();
    dispose(active.items);
    active=undefined;
  }
  async function set(option,report=()=>{}){
    if(disposed)return;
    const token=++epoch;
    if(!option){detach();report({id:null,status:'ready'});return;}
    if(active?.id===option.id){report({id:active.id,status:'ready'});return;}
    report({id:active?.id??null,status:'loading'});
    let items;
    try{
      const {scene:source}=await load(option.path);
      items=resources(source);
      if(disposed||token!==epoch){dispose(items);return;}
      if(!Array.isArray(option.replaces)||!option.replaces.length)throw Error('Missing default top mesh list');
      const old=option.replaces.map(name=>{
        const mesh=armature.getObjectByName(name);
        if(!mesh?.isSkinnedMesh)throw Error('Unknown default top mesh: '+name);
        return mesh;
      });
      const live=new Map();
      for(const {skeleton} of old)for(const [i,bone] of skeleton.bones.entries()){
        const match=live.get(bone.name),inverse=skeleton.boneInverses[i];
        if(match&&(match.bone!==bone||!sameBind(match.inverse,inverse)))throw Error('Ambiguous bind pose: '+bone.name);
        live.set(bone.name,{bone,inverse});
      }
      const meshes=[];
      source.traverse(mesh=>{
        if(!mesh.isMesh)return;
        if(!mesh.isSkinnedMesh||mesh.morphTargetInfluences?.length||!mesh.geometry.getAttribute('skinWeight')||!mesh.geometry.getAttribute('skinIndex'))
          throw Error('Expected only skinned top meshes without morphs');
        const bones=mesh.skeleton.bones.map((bone,index)=>{
          const match=live.get(bone.name);
          if(!match||!sameBind(match.inverse,mesh.skeleton.boneInverses[index]))throw Error('Incompatible top bind pose: '+bone.name);
          return match.bone;
        });
        meshes.push({mesh,bones,inverses:mesh.skeleton.boneInverses.map(matrix=>matrix.clone()),bind:mesh.bindMatrix.clone()});
      });
      if(!meshes.length)throw Error('Empty top');
      const group=new Group();
      for(const {mesh,bones,inverses,bind} of meshes){
        group.attach(mesh);
        const skeleton=new Skeleton(bones,inverses);
        items.add(skeleton);
        mesh.bind(skeleton,bind);
        mesh.frustumCulled=false;
      }
      detach();
      const hidden=old.map(mesh=>[mesh,mesh.visible]);
      for(const [mesh] of hidden)mesh.visible=false;
      scene.add(group);
      active={id:option.id,group,hidden,items};
      report({id:active.id,status:'ready'});
    }catch(error){
      if(items)dispose(items);
      if(!disposed&&token===epoch)report({id:active?.id??null,status:'error'});
    }
  }
  return {set,dispose(){disposed=true;++epoch;detach();}};
}
