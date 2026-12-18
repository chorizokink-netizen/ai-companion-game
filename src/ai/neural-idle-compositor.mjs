// Single grounded texture warp. No added frames, face overlays, color shift or voice changes.
const vertex = `#version 300 es
out vec2 uv;
void main(){
 vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
 gl_Position=vec4(p,0.,1.); uv=vec2(.5*p.x+.5,.5-.5*p.y);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D frame, nightField;
uniform vec2 pivot, faceR, eL, eR, eyeR, renderRatio;
uniform float angle, headX, shoulderY, chinY, night;
uniform vec2 gaze;
in vec2 uv; out vec4 pixel;
float region(vec2 p,vec2 c,vec2 r,float lo,float hi){
 return 1.-smoothstep(lo,hi,length((p-c)/max(r,vec2(.0015))));
}
vec3 toLinear(vec3 v){return mix(v/12.92,pow((v+.055)/1.055,vec3(2.4)),step(vec3(.04045),v));}
vec3 toSrgb(vec3 v){return mix(v*12.92,1.055*pow(v,vec3(1./2.4))-.055,step(vec3(.0031308),v));}
void main(){
 vec2 delta=uv-pivot;
 vec2 physical=delta*renderRatio;
 float c=cos(angle), s=sin(angle);
 vec2 rotated=vec2(c*physical.x-s*physical.y,s*physical.x+c*physical.y)/renderRatio;
 vec2 u=uv+region(uv,pivot,faceR,.51,1.3)*(rotated-delta+vec2(headX,0.));
 float y=uv.y-chinY;
 float shoulder=smoothstep(.04,.17,y)*(1.-smoothstep(.26,.41,y))
  *(1.-smoothstep(.24,.52,abs(delta.x)))*smoothstep(.025,.20,abs(delta.x))
  *smoothstep(.015,.07,uv.x)*(1.-smoothstep(.93,.985,uv.x))*(1.-smoothstep(.96,.995,uv.y));
 u.y+=shoulderY*shoulder;
 float eye=max(region(u,eL,eyeR,.22,1.),region(u,eR,eyeR,.22,1.));
 u+=eye*gaze;
 vec3 v=texture(frame,clamp(u,vec2(0.),vec2(1.))).rgb;
 if(night>.5){
   vec2 gUV=clamp(uv,vec2(.5/360.,.5/640.),vec2(1.-.5/360.,1.-.5/640.));
   vec3 hi=texture(nightField,vec2(gUV.x*.5,gUV.y)).rgb;
   vec3 lo=texture(nightField,vec2(.5+gUV.x*.5,gUV.y)).rgb;
   v=toSrgb(clamp(toLinear(v)*1.28*(256.*hi+lo)/257.,0.,1.));
 }
 pixel=vec4(v,1.);
}`;
export function makeIdleCompositor(canvas, anchors, nightImage){
 const gl=canvas.getContext("webgl2",{alpha:false, antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:true});
 if(!gl) return null;
 const compile=(type,source)=>{
  const shader=gl.createShader(type); gl.shaderSource(shader,source); gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
 };
 const vs=compile(gl.VERTEX_SHADER,vertex), fs=compile(gl.FRAGMENT_SHADER,fragment);
 const p=gl.createProgram(); gl.attachShader(p,vs); gl.attachShader(p,fs); gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
 gl.useProgram(p);
 const u=Object.fromEntries(["frame","nightField","pivot","faceR","eL","eR","eyeR","renderRatio","angle","headX","shoulderY","chinY","night","gaze"].map(k=>[k,gl.getUniformLocation(p,k)]));
 gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
 const texture = slot=>{
  const t=gl.createTexture(); gl.activeTexture(gl.TEXTURE0+slot); gl.bindTexture(gl.TEXTURE_2D,t);
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
  return t;
 };
 const frame=texture(0), field=texture(1);
 if(nightImage) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,nightImage);
 else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
 gl.uniform1i(u.frame,0);gl.uniform1i(u.nightField,1);
 gl.uniform2fv(u.pivot,anchors.pivot);gl.uniform2fv(u.faceR,anchors.faceR);
 gl.uniform2fv(u.eL,anchors.left);gl.uniform2fv(u.eR,anchors.right);
 gl.uniform2f(u.eyeR,anchors.eyeRX,anchors.eyeRY);gl.uniform1f(u.chinY,anchors.chinY);
 gl.uniform2f(u.renderRatio,720,1280);
 let source;
 return {
  draw(video,m,amount=0){
   if(video.readyState<2||gl.isContextLost()) return false;
   gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,frame);
   if(source!==video){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video); source=video;
   } else {
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,video);
   }
   gl.uniform1f(u.angle,m.rollDeg*Math.PI/180);
   gl.uniform1f(u.headX,m.headX/720);gl.uniform1f(u.shoulderY,m.shoulderY/1280);
   gl.uniform2f(u.gaze,m.gazeX/720,m.gazeY/1280);
   gl.uniform1f(u.night,nightImage&&amount ? 1 : 0);
   gl.viewport(0,0,canvas.width,canvas.height); gl.drawArrays(gl.TRIANGLES,0,3);
   return true;
  },
  close(){ for(const t of [frame,field]) gl.deleteTexture(t); gl.deleteProgram(p); for(const s of [vs,fs]) gl.deleteShader(s); }
 };
}
