export const ORBIT_LIMITS={yaw:60,pitch:20,zoomMin:.78,zoomMax:1.2};
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const limit=(view)=>({yaw:clamp(view.yaw,-60,60),pitch:clamp(view.pitch,-20,20),zoom:clamp(view.zoom,.78,1.2)});
const neutral=()=>({yaw:0,pitch:0,zoom:1});

export function createCallOrbit(){
 const points=new Map();
 let target=neutral(),actual=neutral(),start=null,pinch=null,drift=null,lastTap=null,skipTap=false,engaged=false;
 return {
   get engaged(){return engaged},
   get view(){return actual},
   down(id,x,y,at){
     const point={x,y,at}; points.set(id,point);
     if(points.size===1){start={...point,id};skipTap=false;drift=null}
     else{
       skipTap=true;lastTap=null;
       if(points.size===2)pinch={distance:Math.max(1,distance(...points.values())),zoom:target.zoom};
     }
   },
   move(id,x,y,at){
     const previous=points.get(id);
     if(!previous||(x===previous.x&&y===previous.y))return;
     const point={x,y,at};points.set(id,point);
     if(points.size===2&&pinch){
       engaged=true;
       target=limit({...target,zoom:pinch.zoom*pinch.distance/Math.max(1,distance(...points.values()))});
       return;
     }
     if(points.size!==1||!start||start.id!==id)return;
     if(!skipTap&&distance(start,point)<9)return;
     const from=skipTap?previous:start;
     skipTap=true;engaged=true;lastTap=null;
     const dx=(point.x-from.x)*.29,dy=(point.y-from.y)*.17,dt=Math.max(12,at-from.at);
     target=limit({...target,yaw:target.yaw-dx,pitch:target.pitch+dy});
     drift={yaw:clamp(-dx/dt,-.45,.45),pitch:clamp(dy/dt,-.25,.25),at};
   },
   end(id,x,y,at,cancelled=false){
     if(!points.has(id))return;
     if(points.size===1&&start?.id===id&&!cancelled)this.move(id,x,y,at);
     const single=points.size===1&&start?.id===id;
     points.delete(id);pinch=null;
     if(!single){
       start=null;drift=null;
       if(points.size===2)pinch={distance:Math.max(1,distance(...points.values())),zoom:target.zoom};
       return;
     }
     const point={x,y,at};
     const short=!cancelled&&!skipTap&&at-start.at<320;
     start=null;
     if(short){
       const twice=lastTap&&at-lastTap.at<310&&distance(lastTap,point)<32;
       lastTap=twice?null:point;
       if(twice){target=neutral();return 'reset'}
       return 'tap';
     }
     lastTap=null;
     if(!cancelled&&drift&&at-drift.at<80)target=limit({...target,yaw:target.yaw+75*drift.yaw,pitch:target.pitch+75*drift.pitch});
     drift=null;
   },
   tick(ms){
     const factor=1-Math.exp(-Math.min(64,Math.max(0,ms))/65);
     for(const key of ['yaw','pitch','zoom']){
       const delta=target[key]-actual[key];
       actual[key]=Math.abs(delta)<.001?target[key]:actual[key]+delta*factor;
     }
     return actual;
   }
 };
}
