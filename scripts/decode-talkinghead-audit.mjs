/** Audit quantized bind-space mesh coordinates in the same rest meters used
 * by an unquantized source. Mutates only the in-memory audit document. */
import {dequantize} from '@gltf-transform/functions'
import {Matrix4,Vector3} from 'three'
export async function decodeForAudit(document){
 const root=document.getRoot();
 if(!root.listExtensionsUsed().some(e=>e.extensionName==='KHR_mesh_quantization'))return root;
 await document.transform(dequantize());
 for(const node of root.listNodes()){
  const skin=node.getSkin(),mesh=node.getMesh();
  if(!mesh||!skin)continue;
  const joints=skin.listJoints(),index=joints.findIndex(j=>j.getName()==='Hips');
  if(index<0)continue;
  const ibm=skin.getInverseBindMatrices().getArray().slice(index*16,(index+1)*16);
  const rest=new Matrix4().fromArray(joints[index].getWorldMatrix()).multiply(new Matrix4().fromArray(ibm));
  const displacement=rest.clone().setPosition(0,0,0);
  const decode=(base,mat)=>{
   const acc=base.clone(),a=acc.getArray().slice(),v=new Vector3();
   for(let i=0;i<a.length;i+=3){v.fromArray(a,i).applyMatrix4(mat);a[i]=v.x;a[i+1]=v.y;a[i+2]=v.z;}
   acc.setArray(a);return acc;
  };
  for(const p of mesh.listPrimitives()){
   p.setAttribute('POSITION',decode(p.getAttribute('POSITION'),rest));
   for(const t of p.listTargets())if(t.getAttribute('POSITION'))t.setAttribute('POSITION',decode(t.getAttribute('POSITION'),displacement));
  }
 }
 return root;
}
