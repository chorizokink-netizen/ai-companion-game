import {useLayoutEffect, useMemo} from 'react'
import {useFrame,useThree} from '@react-three/fiber'
import {ACESFilmicToneMapping, AlwaysDepth, DepthTexture, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  LinearFilter, NearestFilter, ShaderMaterial, SRGBColorSpace, UnsignedIntType, Vector2, WebGLRenderTarget} from 'three'

export const roomLayer=1

// Camera and furniture are still at each station. Keep their color AND depth
// between frames, so moving hands and props remain correctly behind furniture.
export function StaticRoomPass({revision,focusDistance=0}) {
  const world=useThree(state=>state.scene)
  const canvas=useThree(state=>state.gl.domElement)
  const pass=useMemo(()=>{
    const target=new WebGLRenderTarget(1,1,{
      type:HalfFloatType,
      depthTexture:new DepthTexture(1,1,UnsignedIntType)
    })
    const displayFilter=focusDistance?LinearFilter:NearestFilter
    const display=new WebGLRenderTarget(1,1,{depthBuffer:false,minFilter:displayFilter,magFilter:displayFilter})
    const geometry=new PlaneGeometry(2,2)
    const camera=new OrthographicCamera()
    const quad=(uniforms,fragmentShader,depth=true)=>{
      const material=new ShaderMaterial({
        uniforms,fragmentShader,depthWrite:depth,depthTest:depth,depthFunc:AlwaysDepth,toneMapped:false,
        vertexShader:`
          varying vec2 vUV;
          void main(){vUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}
        `,
      })
      const mesh=new Mesh(geometry,material)
      mesh.frustumCulled=false
      const scene=new Scene()
      scene.add(mesh)
      return {scene,material,mesh}
    }
    const bake=quad({
      roomColor:{value:target.texture},roomDepth:{value:target.depthTexture},
      texel:{value:new Vector2(1,1)}, lens:{value:new Vector2(.08,30)},
    },`
      varying vec2 vUV;
      uniform sampler2D roomColor,roomDepth;
      uniform vec2 texel,lens;
      #include <packing>
      #include <tonemapping_pars_fragment>
      void main(){
        vec4 color=texture2D(roomColor,vUV);
        float depth=texture2D(roomDepth,vUV).r;
        ${focusDistance?`
          // A depth-aware focus pass over the cached room. The avatar is
          // composited afterward, so the lens never smears face or hair.
          float distanceToLens=-perspectiveDepthToViewZ(depth,lens.x,lens.y);
          float unfocused=smoothstep(.35,2.8,abs(distanceToLens-${focusDistance.toFixed(3)}));
          vec2 offset=texel*mix(.5,4.0,unfocused);
          vec3 blurred=color.rgb*4.0;
          blurred+=texture2D(roomColor,vUV+vec2(offset.x,0.)).rgb*2.0;
          blurred+=texture2D(roomColor,vUV-vec2(offset.x,0.)).rgb*2.0;
          blurred+=texture2D(roomColor,vUV+vec2(0.,offset.y)).rgb*2.0;
          blurred+=texture2D(roomColor,vUV-vec2(0.,offset.y)).rgb*2.0;
          blurred+=texture2D(roomColor,vUV+offset).rgb;
          blurred+=texture2D(roomColor,vUV-offset).rgb;
          blurred+=texture2D(roomColor,vUV+vec2(offset.x,-offset.y)).rgb;
          blurred+=texture2D(roomColor,vUV+vec2(-offset.x,offset.y)).rgb;
          color.rgb=blurred/16.0;
        `:''}
        if(depth<1.0)color.rgb=ACESFilmicToneMapping(color.rgb);
        gl_FragColor=sRGBTransferOETF(color);
      }
    `,false)
    const composite=quad({
      roomColor:{value:display.texture},roomDepth:{value:target.depthTexture},
    },`
      varying vec2 vUV;
      uniform sampler2D roomColor,roomDepth;
      void main(){
        gl_FragColor=texture2D(roomColor,vUV);
        ${focusDistance?'':'gl_FragDepth=texture2D(roomDepth,vUV).r;'}
      }
    `,!focusDistance)
    composite.mesh.removeFromParent()
    composite.mesh.visible=false
    composite.mesh.renderOrder=-Infinity
    return {bake,composite,geometry,target,display,camera,size:new Vector2(),revision:-1}
  },[focusDistance])
  useLayoutEffect(()=>{
    world.add(pass.composite.mesh)
    const reset=()=>{pass.revision=-1;pass.supported=undefined}
    canvas.addEventListener('webglcontextrestored',reset)
    return ()=>{
      canvas.removeEventListener('webglcontextrestored',reset)
      pass.composite.mesh.removeFromParent()
      pass.display.dispose();pass.target.dispose();pass.bake.material.dispose()
      pass.composite.material.dispose();pass.geometry.dispose()
    }
  },[pass,world,canvas])
  useFrame(({gl,scene,camera})=>{
    if(!revision.current.ready){gl.render(scene,camera);return}
    const {size,target}=pass
    if(pass.supported===undefined){
      const ctx=gl.getContext()
      pass.supported=gl.extensions.has('EXT_color_buffer_float')
      if(pass.supported){
        const samples=ctx.getInternalformatParameter(ctx.RENDERBUFFER,ctx.RGBA16F,ctx.SAMPLES)
        target.samples=focusDistance?0:Math.min(4,samples?.[0]??0)
      }
    }
    if(!pass.supported||gl.toneMapping!==ACESFilmicToneMapping||gl.outputColorSpace!==SRGBColorSpace){gl.render(scene,camera);return}
    gl.getDrawingBufferSize(size)
    const scale=focusDistance?.5:1
    const w=Math.max(1,Math.round(size.x*scale)), h=Math.max(1,Math.round(size.y*scale))
    const background=scene.background
    const autoClear=gl.autoClear
    const layers=camera.layers.mask
    try {
      if(pass.revision!==revision.current.key || target.width!==w || target.height!==h) {
        target.setSize(w,h)
        camera.layers.set(roomLayer)
        // The production Canvas is opaque. Keep the intermediate linear and apply
        // the display transfer and exposure exactly once in the composite.
        gl.autoClear=true
        gl.setRenderTarget(target)
        const ctx=gl.getContext()
        if(ctx.checkFramebufferStatus(ctx.FRAMEBUFFER)!==ctx.FRAMEBUFFER_COMPLETE){
          pass.supported=false
          gl.setRenderTarget(null)
          camera.layers.mask=layers
          gl.render(scene,camera)
          return
        }
        gl.render(scene,camera)
        // Tone-map the room once, not once per animation frame.
        pass.display.setSize(w,h)
        pass.bake.material.uniforms.texel.value.set(1/w,1/h)
        pass.bake.material.uniforms.lens.value.set(camera.near,camera.far)
        pass.bake.material.uniforms.toneMappingExposure={value:gl.toneMappingExposure}
        gl.setRenderTarget(pass.display)
        gl.render(pass.bake.scene,pass.camera)
        gl.setRenderTarget(null)
        pass.revision=revision.current.key
      }
      camera.layers.set(0)
      scene.background=null
      gl.autoClear=false
      // The fixed call lens has no room geometry between it and the avatar.
      // Retain room depth for the cached focus blur, but avoid rewriting every
      // screen pixel's depth from a texture in the foreground call render.
      if(focusDistance)gl.clearDepth()
      // Regular activities still need the depth composite for prop occlusion.
      pass.composite.mesh.visible=true
      gl.render(scene,camera)
    } finally {
      if(gl.getRenderTarget())gl.setRenderTarget(null)
      pass.composite.mesh.visible=false
      gl.autoClear=autoClear
      camera.layers.mask=layers
      scene.background=background
    }
  },1)
  return null
}
