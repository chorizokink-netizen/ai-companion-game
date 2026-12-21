import {Quaternion,Vector3} from 'three';

const sides=['Left','Right'];
const point=new Vector3(),joint=new Vector3(),forward=new Vector3(),target=new Vector3();
const rootQ=new Quaternion(),parentQ=new Quaternion(),delta=new Quaternion();

function aimLocal(armature,bone,child,x,z){
 // Solve once using the actual joint directions: Mira and Marko have
 // different rest axes. Targets are body-relative, not camera-relative.
 armature.getWorldQuaternion(rootQ);
 bone.parent.getWorldQuaternion(parentQ).invert();
 target.set(x,-1,z).normalize().applyQuaternion(rootQ).applyQuaternion(parentQ);
 forward.copy(child.position).normalize().applyQuaternion(bone.quaternion);
 bone.quaternion.premultiply(delta.setFromUnitVectors(forward,target));
}

/** Relax the upper arms beside the ribs and leave a slight elbow bend.
 * The authored right/left difference avoids a rigid mirror pose. Only the
 * render layer sees these rotations; TalkingHead still owns the live rig. */
export function createRocketboxRestPose(armature,gender){
 const hips=armature.getObjectByName('Hips');
 const bones=[];
 if(hips){
   hips.getWorldPosition(point);
   for(const [i,name] of sides.entries()){
     const arm=armature.getObjectByName(name+'Arm');
     const elbow=armature.getObjectByName(name+'ForeArm');
     const hand=armature.getObjectByName(name+'Hand');
     if(!arm?.parent||elbow?.parent!==arm||hand?.parent!==elbow||
        elbow.position.lengthSq()<1e-8||hand.position.lengthSq()<1e-8)continue;
     // Compute the side from the imported rig rather than assuming
     // "left" always corresponds to positive X.
     armature.getWorldQuaternion(rootQ).invert();
     const side=Math.sign(arm.getWorldPosition(joint).sub(point).applyQuaternion(rootQ).x);
     if(!side)continue;
     const originalArm=arm.quaternion.clone(),originalElbow=elbow.quaternion.clone();
     const clearance=gender==='male'?.205:.178;
     try{
       aimLocal(armature,arm,elbow,side*(clearance+i*.031),-.047+i*.034);
       aimLocal(armature,elbow,hand,side*(.071-i*.040),.183+i*.101);
       bones.push({bone:arm,pose:arm.quaternion.clone(),saved:originalArm},
         {bone:elbow,pose:elbow.quaternion.clone(),saved:originalElbow});
     }finally{
       arm.quaternion.copy(originalArm);elbow.quaternion.copy(originalElbow);
     }
   }
 }
 return render=>{
   for(const {bone,pose,saved} of bones){saved.copy(bone.quaternion);bone.quaternion.copy(pose);}
   try{return render();}
   finally{for(const {bone,saved} of bones)bone.quaternion.copy(saved);}
 };
}
