export function createFrameRenderer(canvas){
 const gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
 if(!gl)throw Error('WebGL unavailable for persistent video');
 function compile(kind,source){
  const shader=gl.createShader(kind);gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const msg=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw Error(msg);}
  return shader;
 }
 const vs=compile(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 uv;void main(){gl_Position=vec4(p,0.,1.);uv=vec2((p.x+1.)*.5,(1.-p.y)*.5);}');
 const fs=compile(gl.FRAGMENT_SHADER,`precision highp float;
 varying vec2 uv;
 uniform sampler2D yTex,uTex,vTex;
 uniform vec4 matrix;
 uniform vec2 levels;
 void main(){
  float y=(texture2D(yTex,uv).r-levels.x)*levels.y;
  float cb=texture2D(uTex,uv).r-128./255.;
  float cr=texture2D(vTex,uv).r-128./255.;
  gl_FragColor=vec4(clamp(vec3(y+cr*matrix.x,y+cb*matrix.y+cr*matrix.z,y+cb*matrix.w),0.,1.),1.);
 }`);
 const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 gl.deleteShader(vs);gl.deleteShader(fs);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);throw Error('Planar video shader link failed');}
 gl.useProgram(program);
 const quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quad);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
 const a=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
 const tex=Array.from({length:3},(_,i)=>{
  const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);
  for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
  for(const p of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
  gl.uniform1i(gl.getUniformLocation(program,['yTex','uTex','vTex'][i]),i);return t;
 });
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
 const matrixLoc=gl.getUniformLocation(program,'matrix'),levelsLoc=gl.getUniformLocation(program,'levels');
 let width=0,height=0,buffer=null,pointer=0,views=null,matrixKey=0;
 function drawPacked(core,base,w,h) {
  if(gl.isContextLost())throw Error('Video context lost');
  if(w!==width||h!==height){
   width=w;height=h;buffer=null;gl.viewport(0,0,canvas.width,canvas.height);
   for(let i=0;i<3;i++){
    gl.activeTexture(gl.TEXTURE0+i);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,w>>(i!==0),h>>(i!==0),0,gl.LUMINANCE,gl.UNSIGNED_BYTE,null);
   }
  }
  if(buffer!==core.HEAPU8.buffer||pointer!==base){
   buffer=core.HEAPU8.buffer;pointer=base;
   const y=w*h,uv=y/4;
   if(base<=0||base+y+uv*2>buffer.byteLength)throw Error('Packed I420 outside decoder arena');
   views=[new Uint8Array(buffer,base,y),new Uint8Array(buffer,base+y,uv),new Uint8Array(buffer,base+y+uv,uv)];
  }
  const matrix=core._clip_matrix(),full=core._clip_range()===2,b709=matrix===1||(matrix!==5&&matrix!==6&&height>=720);
  const key=1+Number(full)+2*Number(b709);
  if(key!==matrixKey){
   matrixKey=key;const factor=full?1:255/224;
   if(b709)gl.uniform4f(matrixLoc,1.5748*factor,-.187324*factor,-.468124*factor,1.8556*factor);
   else gl.uniform4f(matrixLoc,1.402*factor,-.344136*factor,-.714136*factor,1.772*factor);
   gl.uniform2f(levelsLoc,full?0:16/255,full?1:255/219);
  }
  for(let i=0;i<3;i++){
   gl.activeTexture(gl.TEXTURE0+i);
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w>>(i!==0),h>>(i!==0),gl.LUMINANCE,gl.UNSIGNED_BYTE,views[i]);
  }
  if(gl.getError()!==gl.NO_ERROR)throw Error('Packed texture upload failed');
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 }
 canvas.dataset.planarSource='I420';canvas.dataset.planarCopy='yes';
 return {drawPacked,release(){buffer=null;views=null;for(const t of tex)gl.deleteTexture(t);gl.deleteBuffer(quad);gl.deleteProgram(program);}};
}
