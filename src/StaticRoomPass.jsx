import {useLayoutEffect, useMemo} from 'react'
import {useFrame,useThree} from '@react-three/fiber'
import {ACESFilmicToneMapping, AlwaysDepth, DepthTexture, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  NearestFilter, ShaderMaterial, SRGBColorSpace, UnsignedIntType, Vector2, WebGLRenderTarget} from 'three'

export const roomLayer=1

// Camera and furniture are still at each station. Keep their color AND depth
// between frames, so moving hands and props remain correctly behind furniture.
export function StaticRoomPass({revision}) {
  const world=useThree(state=>state.scene)
  const canvas=useThree(state=>state.gl.domElement)
  const pass=useMemo(()=>{
    const target=new WebGLRenderTarget(1,1,{
      type:HalfFloatType,
      depthTexture:new DepthTexture(1,1,UnsignedIntType)
    })
    const display=new WebGLRenderTarget(1,1,{depthBuffer:false,minFilter:NearestFilter,magFilter:NearestFilter})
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
    },`
      varying vec2 vUV;
      uniform sampler2D roomColor,roomDepth;
      #include <tonemapping_pars_fragment>
      void main(){
        vec4 color=texture2D(roomColor,vUV);
        if(texture2D(roomDepth,vUV).r<1.0)color.rgb=ACESFilmicToneMapping(color.rgb);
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
        gl_FragDepth=texture2D(roomDepth,vUV).r;
      }
    `)
    composite.mesh.removeFromParent()
    composite.mesh.visible=false
    composite.mesh.renderOrder=-Infinity
    return {bake,composite,geometry,target,display,camera,size:new Vector2(),revision:-1}
  },[])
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
    if(!revision.current.ready||revision.current.dynamic){gl.render(scene,camera);return}
    const {size,target}=pass
    if(pass.supported===undefined){
      const ctx=gl.getContext()
      pass.supported=gl.extensions.has('EXT_color_buffer_float')
      if(pass.supported){
        const samples=ctx.getInternalformatParameter(ctx.RENDERBUFFER,ctx.RGBA16F,ctx.SAMPLES)
        target.samples=Math.min(4,samples?.[0]??0)
      }
    }
    if(!pass.supported||gl.toneMapping!==ACESFilmicToneMapping||gl.outputColorSpace!==SRGBColorSpace){gl.render(scene,camera);return}
    gl.getDrawingBufferSize(size)
    const background=scene.background
    const autoClear=gl.autoClear
    const layers=camera.layers.mask
    try {
      if(pass.revision!==revision.current.key || target.width!==size.x || target.height!==size.y) {
        target.setSize(size.x,size.y)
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
        pass.display.setSize(size.x,size.y)
        pass.bake.material.uniforms.toneMappingExposure={value:gl.toneMappingExposure}
        gl.setRenderTarget(pass.display)
        gl.render(pass.bake.scene,pass.camera)
        gl.setRenderTarget(null)
        pass.revision=revision.current.key
      }
      camera.layers.set(0)
      scene.background=null
      gl.autoClear=false
      // Same render list as the avatar: the quad replaces the entire previous
      // color and depth before Three draws any other opaque/transparent objects.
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
