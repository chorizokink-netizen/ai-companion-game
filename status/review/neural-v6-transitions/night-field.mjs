/** Asset-directory helper; no change to voice or media playback.
 *  gainImage must be fetched/decoded with colorSpaceConversion:'none'.
 *  Keep nightMode latched for the call, never shade already-graded night assets.
 */
export async function fetchGainImage(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Cannot fetch the portrait light field");
  return createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none", premultiplyAlpha: "none",
  });
}
export function attachNightField(canvas, gainImage) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  };
  const vs = shader(gl.VERTEX_SHADER, `#version 300 es
    out vec2 uv;
    void main() {
      vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
      gl_Position=vec4(p,0.,1.); uv=vec2(.5*p.x+.5,.5-.5*p.y);
    }`);
  const fs = shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    uniform sampler2D frame, gainTex; uniform float nightStrength;
    in vec2 uv; out vec4 pixel;
    vec3 srgbToLinear(vec3 v) {
      return mix(v/12.92, pow((v+.055)/1.055,vec3(2.4)),step(vec3(.04045),v));
    }
    vec3 linearToSrgb(vec3 v) {
      return mix(v*12.92,1.055*pow(v,vec3(1./2.4))-.055,step(vec3(.0031308),v));
    }
    void main() {
      vec2 u=clamp(uv,vec2(.5/360.,.5/640.),vec2(1.-.5/360.,1.-.5/640.));
      vec3 hi=texture(gainTex,vec2(u.x*.5,u.y)).rgb;
      vec3 lo=texture(gainTex,vec2(.5+u.x*.5,u.y)).rgb;
      vec3 g=1.28*(256.*hi+lo)/257.;
      vec3 v=texture(frame,uv).rgb;
      pixel=vec4(linearToSrgb(clamp(srgbToLinear(v)*mix(vec3(1.),g,nightStrength),0.,1.)),1.);
    }`);
  const program = gl.createProgram();
  gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  const texture = (unit) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE));
    [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER].forEach(k => gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR));
    return t;
  };
  const color = texture(0), gain = texture(1);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,gainImage);
  gl.uniform1i(gl.getUniformLocation(program,"frame"),0);
  gl.uniform1i(gl.getUniformLocation(program,"gainTex"),1);
  const strength = gl.getUniformLocation(program,"nightStrength");
  return {
    draw(video, amount) {
      if (video.readyState < 2) return false;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,color);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.uniform1f(strength,Math.max(0,Math.min(1,amount)));
      gl.drawArrays(gl.TRIANGLES,0,3); return true;
    },
    close() {
      [color,gain].forEach(t => gl.deleteTexture(t)); gl.deleteProgram(program);
      [vs,fs].forEach(s => gl.deleteShader(s));
    },
  };
}
