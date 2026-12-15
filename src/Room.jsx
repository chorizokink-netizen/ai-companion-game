import React, { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import { Color, MathUtils, SphereGeometry, Vector3 } from 'three'

const C = {
  ivory:'#efd9b7', cream:'#e8d1ad', floor:'#aa704f', wall:'#c7a284',
  rose:'#a24f44', teal:'#37675f', green:'#234943', oak:'#8b593f',
  lightWood:'#bb835e', white:'#f0dfc7', black:'#2c3538', gold:'#da9560',
}
const sphereGeometry=new SphereGeometry(1,18,14)
const shade=(hex,base,t)=>new Color(hex).lerp(new Color(base),t)
function Material({color,rough=.7,metal=0,glow=0}) {
  return <meshStandardMaterial color={color} roughness={rough} metalness={metal} emissive={glow?color:0} emissiveIntensity={glow}/>
}
function Ball({p=[0,0,0],s=[1,1,1],c,r=[0,0,0],shadow=false,glow=0}) {
  return <mesh position={p} scale={s} rotation={r} castShadow={shadow} geometry={sphereGeometry}>
    <Material color={c} glow={glow}/>
  </mesh>
}
function Box({p=[0,0,0],s,c,r=[0,0,0],edge=0,shadow=false,receive=false,rough=.73,metal=0,glow=0}) {
  const mat=<Material color={c} rough={rough} metal={metal} glow={glow}/>
  if(edge) return <RoundedBox args={s} radius={edge} smoothness={2} position={p} rotation={r} castShadow={shadow} receiveShadow={receive}>{mat}</RoundedBox>
  return <mesh position={p} rotation={r} castShadow={shadow} receiveShadow={receive}><boxGeometry args={s}/>{mat}</mesh>
}
function Tube({p=[0,0,0],r=[0,0,0],a,b=a,h,c,shadow=false,rough=.65,metal=0,glow=0}) {
  return <mesh position={p} rotation={r} castShadow={shadow}>
    <cylinderGeometry args={[a,b,h,14]}/><Material color={c} rough={rough} metal={metal} glow={glow}/>
  </mesh>
}
function Pot({p,c='#be744f',size=1,leaves=true}) {
  return <group position={p} scale={size}>
    <Tube p={[0,.135,0]} a={.13} b={.09} h={.26} c={c}/>
    <Tube p={[0,.264,0]} a={.141} h={.041} c={c}/>
    {leaves&&<>
      <Tube p={[0,.43,0]} a={.009} h={.34} c={C.green}/>
      {[[-.09,.43,.01,-.66], [.10,.48,-.01,.67],[.025,.61,0,-.21],[-.015,.53,.07,.29],[.15,.39,.025,1.08],[-.135,.51,-.04,-.95]].map(([x,y,z,a],i)=><Ball key={i} p={[x,y,z]} s={[.065,.16,.051]} r={[i*.22,0,-a]} c={['#69865b','#496e58','#81956b'][i%3]}/>)}
    </>}
  </group>
}
function Cup({p,c=C.cream,scale=1,steam=false}) {
  const vap=useRef()
  useFrame(({clock})=>{
    if(!vap.current) return
    const t=clock.elapsedTime
    vap.current.position.y=.2+Math.sin(t*1.6)*.025
    vap.current.rotation.y=t*.38
  })
  return <group position={p} scale={scale}>
    <Tube p={[0,.072,0]} a={.076} b={.059} h={.145} c={c} rough={.23}/>
    <Tube p={[0,.145,0]} a={.065} h={.009} c='#84543c'/>
    <mesh position={[.078,.081,0]}><torusGeometry args={[.044,.012,8,18]}/><Material color={c} rough={.22}/></mesh>
    <Tube p={[0,.012,0]} a={.105} h={.013} c={c} rough={.24}/>
    {steam&&<group ref={vap}>{[0,1,2].map((x)=><mesh key={x} position={[.02*Math.sin(x*2),x*.055,0]} scale={[.018,.04,.018]}><sphereGeometry args={[1,10,7]}/><meshBasicMaterial color='#fff4d8' transparent opacity={.12-x*.021} depthWrite={false}/></mesh>)}</group>}
  </group>
}
function Table({p=[0,0,0],width=1.5,depth=.68,height=.58,c=C.lightWood}) {
  return <group position={p}>
    <Box p={[0,height,0]} s={[width,.09,depth]} edge={.036} c={c} shadow receive/>
    {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,z],i)=><Box key={i} p={[x*(width/2-.095),height/2,z*(depth/2-.07)]} r={[z*.08,0,x*.08]} s={[.069,height,.078]} c={C.oak} edge={.014} shadow/>)}
  </group>
}
function Window({activity}) {
  const evening=activity==='movie'
  return <group position={[.96,2.25,-2.14]}>
    <Box p={[0,0,-.038]} s={[2.26,1.51,.031]} c={evening?'#355067':'#9bc7bf'} glow={evening?.2:.43}/>
    <Box p={[0,-.51,-.009]} s={[2.22,.42,.015]} c={evening?'#2a5055':'#88ac92'} glow={.18}/>
    <Ball p={[-.59,.285,.001]} s={[.15,.15,.009]} c={evening?'#dfd4b8':'#ffe6a5'} glow={.7}/>
    {[[-.76,-.38,.46,.24,-.17],[-.25,-.54,.6,.295,.25],[.38,-.50,.62,.22,.38],[.73,-.45,.34,.23,-.52]].map(([x,y,a,b,r],i)=>
      <Ball key={i} p={[x,y,.013+i*.002]} s={[a,b,.012]} r={[0,0,r]} c={evening?['#214451','#44636a','#294951','#365260'][i]:['#779f84','#688f79','#60957e','#85a58b'][i]}/>)}
    {(evening?[[.46,.35],[.64,.52],[-.5,.51],[.22,.56],[.87,.35]]:[[.24,.43],[.38,.475],[.55,.44]]).map(([x,y],i)=>
      <Ball key={i} p={[x,y,.018]} s={evening?[.014,.014,.006]:[.15,.027,.009]} c='#eadac1' glow={.35}/>)}
    {[[-1.16,0,.074,1.58],[1.16,0,.074,1.58],[0,.77,2.38,.074],[0,-.76,2.38,.074],[0,.008,2.23,.032],[0,0,.04,1.46]].map(([x,y,w,h],i)=>
      <Box key={i} p={[x,y,.062]} s={[w,h,.098]} c={C.cream} edge={.013} shadow/>)}
    <Box p={[0,-.806,.104]} s={[2.49,.088,.29]} c={C.lightWood} edge={.023} shadow/>
    <Tube p={[0,.91,.2]} r={[0,0,Math.PI/2]} a={.035} h={2.9} c={C.oak} metal={.25}/>
    {[-1,1].map(side=><group key={side} position={[side*1.18,.81,.19]}>
      {[0,1,2,3].map(i=><Box key={i} p={[side*i*.062,-.85,.033*Math.cos(i*2)]} r={[0,0,side*(.04+i*.019)]} s={[.111,1.7,.062]} c={['#d39b7e','#bc846e','#d7a182','#b47b65'][i]} edge={.025}/>)}
    </group>)}
    <Pot p={[.86,-.76,.116]} size={.55} c='#d39766'/>
  </group>
}
function Sofa() {
  return <group position={[-1.19,0,-1.34]}>
    {[-1,1].map(i=><React.Fragment key={i}><Box p={[i*.93,.10,.39]} s={[.12,.21,.115]} c={C.oak} edge={.022} shadow/><Box p={[i*.93,.10,-.31]} s={[.12,.21,.115]} c={C.oak} edge={.022}/></React.Fragment>)}
    <Box p={[0,.292,0]} s={[2.35,.33,1.0]} c='#476a60' edge={.14} shadow receive/>
    <Box p={[0,.76,-.40]} s={[2.33,.75,.30]} c='#426a5f' edge={.14} shadow/>
    {[-1,1].map(i=><React.Fragment key={i}>
      <Box p={[i*.496,.465,.079]} s={[.985,.193,.81]} c='#608278' edge={.12} shadow receive/>
      <Box p={[i*1.085,.57,.082]} s={[.255,.43,.99]} c='#507368' edge={.12} shadow/>
      <Box p={[i*.502,.796,-.297]} r={[-.15,0,0]} s={[.998,.57,.21]} c='#577c70' edge={.11} shadow/>
    </React.Fragment>)}
    <Box p={[-.77,.748,-.17]} r={[-.22,-.1,-.28]} s={[.40,.43,.18]} c='#c98068' edge={.08} shadow/>
    <Box p={[.80,.74,-.166]} r={[-.21,.06,.36]} s={[.40,.43,.19]} c='#dcac73' edge={.08} shadow/>
    <Box p={[-.68,.56,.32]} r={[.08,-.12,0]} s={[.44,.05,.35]} c='#c49774' edge={.018}/>
    <Box p={[-.76,.48,.47]} r={[.17,-.12,0]} s={[.42,.19,.04]} c='#c49774' edge={.013}/>
  </group>
}
function Kitchen() {
  return <group position={[2.44,0,-1.46]}>
    <Box p={[0,.435,0]} s={[1.73,.87,.62]} c='#607c6f' edge={.04} shadow/>
    <Box p={[0,.9,.025]} s={[1.81,.10,.72]} c='#ddb48a' edge={.032} shadow receive/>
    {[-.55,0,.55].map((x,i)=><group key={i} position={[x,.44,.319]}>
      <Box s={[.52,.744,.043]} c={i===1?'#658576':'#698878'} edge={.016}/>
      <Box p={[.121,.262,.049]} s={[.126,.028,.039]} c='#c89c72' edge={.013}/>
    </group>)}
    <Box p={[.438,.958,-.012]} s={[.61,.026,.41]} c='#565957' edge={.015} metal={.35}/>
    <Box p={[.438,.983,-.022]} s={[.49,.028,.30]} c='#3e5453' edge={.033} metal={.28}/>
    <Tube p={[.438,1.093,-.206]} a={.022} h={.235} c='#e6ac74' metal={.65}/>
    <Tube p={[.438,1.205,-.13]} r={[Math.PI/2,0,0]} a={.018} h={.18} c='#e6ac74' metal={.65}/>
    <Pot p={[-.69,.955,-.13]} c='#daa47c' size={.66}/>
    <Ball p={[-.365,.988,.05]} s={[.12,.038,.1]} c='#e2ad78'/>
    {[-.41,-.32,-.38].map((x,i)=><Ball key={i} p={[x,1.027,i*.05-.025]} s={[.049,.048,.045]} c={['#bd6650','#d3ac52','#91a65e'][i]}/>)}
  </group>
}
function Lamp() {
  return <group position={[-2.81,0,-1.64]}>
    <Tube p={[0,.05,0]} a={.20} h={.088} c='#5c5044' shadow/>
    <Tube p={[0,.86,0]} a={.027} h={1.66} c='#987354' metal={.44}/>
    <Tube p={[0,1.77,0]} a={.16} b={.31} h={.39} c='#f3c68c' glow={.36}/>
    <Ball p={[0,1.573,0]} s={[.21,.012,.21]} c='#ffe4af' glow={.75}/>
    <pointLight position={[0,1.54,.14]} intensity={3.1} distance={3.15} color='#ffba78' decay={2}/>
  </group>
}
function Art({p,scale=1}) {
  return <group position={p} scale={scale}>
    <Box s={[.84,1.05,.05]} c='#956a4e' edge={.025} shadow/>
    <Box p={[0,0,.035]} s={[.75,.95,.021]} c='#e7c39e'/>
    <Ball p={[-.075,.20,.049]} s={[.19,.175,.006]} c='#b06f60'/>
    <Ball p={[.13,-.085,.051]} s={[.212,.164,.006]} r={[0,0,.53]} c='#607d6c'/>
    <Ball p={[-.12,-.224,.052]} s={[.157,.112,.006]} r={[0,0,.65]} c='#b38560'/>
  </group>
}
function Stage({preview,activity}) {
  if(preview) return <>
    <color attach="background" args={['#2a4947']}/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.11,0]} receiveShadow>
      <planeGeometry args={[200,200]}/><Material color='#3d5d58'/>
    </mesh>
    <Tube p={[0,-.014,0]} a={.86} b={.9} h={.16} c='#76998a' shadow/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.07,0]} receiveShadow>
      <circleGeometry args={[.85,45]}/><Material color='#93a999'/>
    </mesh>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.072,0]}><ringGeometry args={[.747,.761,56]}/><Material color='#d5bc8d'/></mesh>
  </>
  return <>
    <color attach="background" args={[activity==='movie'?'#2d363e':'#586c60']}/>
    <Box p={[0,-.106,1.3]} s={[13,.21,10.6]} c='#b07b56' receive/>
    <Box p={[0,3.0,-2.22]} s={[11,6.03,.16]} c='#d1a888' receive/>
    <Box p={[-3.85,3.0,-.25]} s={[.15,6.04,4.0]} c='#a88372' receive/>
    <Box p={[0,.091,-2.12]} s={[8,.16,.07]} c='#91664f' edge={.017}/>
    {Array.from({length:18},(_,i)=><Box key={i} p={[-5.1+i*.61,.003,1.38]} s={[.011,.008,7.1]} c={i%3?'#996347':'#9f6b4d'}/>)}
    <Tube p={[-.04,.018,.32]} a={1.48} h={.032} c='#9d5047' rough={.98}/>
    <group position={[-.04,.039,.32]} rotation={[-Math.PI/2,0,0]}>
      <mesh receiveShadow><ringGeometry args={[1.324,1.342,72]}/><Material color='#d7a880'/></mesh>
      <mesh receiveShadow><ringGeometry args={[1.209,1.228,72]}/><Material color='#bb775e'/></mesh>
      <mesh receiveShadow><circleGeometry args={[1.2,72]}/><Material color='#aa6253'/></mesh>
    </group>
    <Window activity={activity}/>
    <Art p={[-1.47,2.1,-2.12]} scale={.92}/>
    <Art p={[-.66,2.23,-2.13]} scale={.57}/>
    <Sofa/><Lamp/><Kitchen/>
    <Pot p={[-2.38,.01,.33]} size={1.34} c='#b87155'/>
    {activity==='room'&&<><Table p={[1.16,.025,.51]} width={1.13} depth={.61} c='#b27c5a'/>
      <Cup p={[1.42,.653,.52]} c='#e7c391'/>
      <Box p={[.90,.663,.54]} s={[.285,.035,.194]} c='#50716a' r={[0,.35,0]} edge={.008}/>
      <Box p={[.90,.641,.54]} s={[.275,.017,.19]} c='#dec69c' r={[0,.35,0]}/>
    </>}
  </>
}

const STATIONS={
  room:{ pos:[.26,.011,.1], cam:[.05,1.26,-.33], zoom:4.39,yaw:.13 },
  movie:{ pos:[-.92,.011,-1.03], cam:[-1.11,1.12,-.65], zoom:3.89,yaw:-.15, seat:true },
  cook:{ pos:[1.32,.011,-.23], cam:[1.39,1.25,-.6], zoom:4.1,yaw:.10 },
  paint:{ pos:[-.41,.011,.16], cam:[.08,1.23,.0], zoom:3.86,yaw:.19 },
  game:{ pos:[-.56,.011,-.36], cam:[-.08,1.13,.14], zoom:3.67,yaw:.12, seat:true },
  tea:{ pos:[.81,.011,-.39], cam:[1.09,1.33,-.80], zoom:3.94,yaw:.1 },
}
const PREVIEW={pos:[0,.074,0],cam:[0,1.18,0],zoom:2.55,yaw:.14}
const bodyY=(male)=>male?1.045:1.021
function Hair({style,color,male}) {
  const dark=shade(color,'#181e22',.21),shine=shade(color,'#e4ad85',.135)
  const long=style==='long', bun=style==='bun',wave=style==='wave'||style==='bob'||style==='1'
  return <group>
    <Ball p={[0,.077,-.047]} s={[.236,.25,.221]} c={dark}/>
    {(long||wave)&&<>
      {[-1,1].map(side=><React.Fragment key={side}>
        <Ball p={[side*.194,long?-.155:-.058,-.062]} s={[.087,long?.38:.23,.152]} r={[0,0,side*(long?.1:.22)]} c={side===1?color:dark}/>
        <Ball p={[side*.218,long?-.216:-.083,-.028]} s={[.054,long?.22:.18,.088]} r={[0,0,-side*.11]} c={shine}/>
      </React.Fragment>)}
      {long&&<Ball p={[0,-.232,-.14]} s={[.242,.39,.148]} c={dark}/>}
    </>}
    {bun&&<>
      <Ball p={[.011,.231,-.123]} s={[.136,.139,.151]} c={dark}/>
      <Ball p={[.028,.294,-.142]} s={[.102,.083,.101]} c={shine}/>
      <Ball p={[-.183,-.029,.024]} s={[.034,.138,.074]} r={[0,0,-.2]} c={color}/>
      <Ball p={[.205,-.054,-.034]} s={[.028,.115,.064]} r={[0,0,.12]} c={dark}/>
    </>}
    <Ball p={[-.029,.161,.015]} s={[.226,male?.165:.154,.218]} c={color} r={[0,0,-.16]}/>
    <Ball p={[-.089,.141,.132]} s={[.144,.08,.113]} c={shine} r={[.08,-.13,-.31]}/>
    <Ball p={[.081,.169,.103]} s={[.119,.08,.125]} c={color} r={[0,-.16,.33]}/>
    <Ball p={[-.179,.053,.092]} s={[.060,.147,.117]} c={dark} r={[0,.26,-.26]}/>
    <Ball p={[.163,.086,.091]} s={[.073,.1,.132]} c={color} r={[0,-.2,.24]}/>
  </group>
}
function Head({rig,skin,hair,hairColor,male}) {
  const blush=shade(skin,'#ac615a',.28),lip=shade(skin,'#883f39',.47)
  const lash=shade(hairColor,'#2a2530',.38)
  const iris=male?'#47655d':'#5f5541'
  return <bone ref={rig.head} position={[0,.701,.012]}>
    <Ball p={[0,.005,0]} s={[male?.229:.219,male?.271:.265,.202]} c={skin} shadow/>
    <Ball p={[0,-.119,.046]} s={[male?.177:.162,.145,.145]} c={skin}/>
    {[-1,1].map((x,i)=><group position={[x*.219,-.03,.004]} key={x}>
      <Ball s={[.039,.068,.036]} c={skin}/>
      <Ball p={[x*.009,.0,.029]} s={[.019,.043,.012]} c={blush}/>
      {!male&&<Ball p={[x*.01,-.065,.017]} s={[.025,.028,.021]} c='#ecb87c' glow={.12}/>}
    </group>)}
    {[-1,1].map((x,i)=><group key={x} position={[x*.087,-.02,.185]} rotation={[0,x*.20,0]}>
      <Ball p={[0,.054,.001]} s={[.061,male?.011:.009,.014]} r={[0,0,x*-.1]} c={lash}/>
      <group ref={rig.eyes[i]}>
        <Ball s={[.054,.031,.023]} c={lash}/>
        <Ball p={[0,-.003,.009]} s={[.049,.025,.02]} c='#f3e8d6'/>
        <group ref={rig.pupils[i]}>
          <Ball p={[.004,-.003,.026]} s={[.021,.025,.011]} c={iris}/>
          <Ball p={[.004,-.004,.036]} s={[.010,.014,.005]} c='#282d31'/>
          <Ball p={[-.001,.005,.041]} s={[.004,.005,.003]} c='#fff5d5' glow={.15}/>
        </group>
      </group>
      <Ball p={[x*.025,-.065,-.006]} s={[.049,.024,.016]} c={blush}/>
    </group>)}
    <Ball p={[0,-.071,.177]} s={[.048,.052,.059]} c={skin}/>
    <Ball p={[0,-.088,.223]} s={[.039,.026,.034]} c={shade(skin,'#ffc29a',.10)}/>
    <group ref={rig.mouth} position={[0,-.153,.179]}>
      <Ball p={[0,-.006,.007]} s={[.053,.017,.024]} c={lip}/>
      <Ball p={[0,-.005,.028]} s={[.042,.0065,.005]} c={shade(lip,'#51282a',.46)}/>
      <Ball p={[0,-.013,.028]} s={[.027,.007,.004]} c={shade(lip,'#d39283',.36)}/>
    </group>
    <Hair style={hair} color={hairColor} male={male}/>
  </bone>
}
function Arm({side,index,wide,rig,skin,shirt,short,activity}) {
  const cuff=shade(shirt,'#2d3235',.16)
  return <bone ref={rig.arms[index]} position={[side*wide,.433,0]}>
    <Ball p={[0,-.141,0]} s={[.087,.192,.086]} c={short?skin:shirt} shadow/>
    {short&&<Ball p={[0,-.047,0]} s={[.099,.123,.097]} c={shirt} shadow/>}
    <bone ref={rig.elbows[index]} position={[0,-.284,0]}>
      <Ball p={[0,-.012,0]} s={[.075,.083,.073]} c={short?skin:shirt}/>
      <Ball p={[0,-.108,0]} s={[.076,.164,.073]} c={short?skin:shirt}/>
      {!short&&<Ball p={[0,-.211,.002]} s={[.073,.053,.071]} c={cuff}/>}
      <bone position={[0,-.242,.011]}>
        <Ball p={[0,-.038,.003]} s={[.061,.088,.048]} c={skin}/>
        <Ball p={[-side*.044,-.035,.035]} s={[.028,.049,.026]} c={skin} r={[0,0,side*.26]}/>
        {index===1&&activity==='paint'&&<group position={[.011,-.053,.081]} rotation={[Math.PI/2,0,.46]}>
          <Tube a={.014} b={.01} h={.26} c='#c89157'/>
          <Tube p={[0,.126,0]} a={.019} h={.05} c='#e9bb80' metal={.5}/>
          <Ball p={[0,.166,0]} s={[.022,.052,.016]} c='#d98a70'/>
        </group>}
      </bone>
    </bone>
  </bone>
}
function Leg({side,index,rig,pants,shoe}) {
  return <bone ref={rig.legs[index]} position={[side*.114,-.065,0]}>
    <Ball p={[0,-.207,0]} s={[.101,.291,.102]} c={pants} shadow/>
    <bone ref={rig.knees[index]} position={[0,-.462,.001]}>
      <Ball p={[0,-.019,0]} s={[.083,.113,.083]} c={pants}/>
      <Ball p={[0,-.167,0]} s={[.079,.226,.087]} c={pants} shadow/>
      <Box p={[0,-.402,.071]} s={[.169,.138,.274]} edge={.064} c={shoe} shadow/>
      <Box p={[0,-.449,.075]} s={[.169,.046,.277]} edge={.019} c='#d8bea0'/>
    </bone>
  </bone>
}
function useRig(){
  const head=useRef(), eyes0=useRef(),eyes1=useRef(),pupils0=useRef(),pupils1=useRef(),mouth=useRef(),
        arm0=useRef(),arm1=useRef(),elbow0=useRef(),elbow1=useRef(),
        leg0=useRef(),leg1=useRef(),knee0=useRef(),knee1=useRef()
  return {head,eyes:[eyes0,eyes1],pupils:[pupils0,pupils1],mouth,arms:[arm0,arm1],
    elbows:[elbow0,elbow1],legs:[leg0,leg1],knees:[knee0,knee1]}
}
function Avatar({avatar,activity,speaking,preview}) {
  const mount=useRef(), hip=useRef(), rig=useRig()
  const a=avatar||{}, male=a.gender==='male'||a.gender==='man'
  const shirt=a.clothes||'#aa725e', skin=a.skin||'#cc9073', hairColor=a.hairColor||'#4a302c'
  const style=a.hair||'wave', outfit=a.outfit||'knit'
  const short=outfit==='shirt'||outfit==='overalls',hoodie=outfit==='hoodie',over=outfit==='overalls'
  const pants=over?shirt:hoodie?'#5c6872':'#464d59',shoe=shade(shirt,'#333b44',.56)
  const place=preview?PREVIEW:STATIONS[activity]||STATIONS.room
  const destination=useMemo(()=>new Vector3(...place.pos),[place])
  const first=useRef(true)
  const listen=useRef(0)
  useFrame(({clock},dt0)=>{
    if(!hip.current||!mount.current||!rig.head.current) return
    const dt=Math.min(.05,dt0),t=clock.elapsedTime
    const move=mount.current,body=hip.current
    if(first.current){move.position.copy(destination);move.rotation.y=place.yaw;first.current=false}
    const dx=destination.x-move.position.x, dz=destination.z-move.position.z
    const distance=Math.hypot(dx,dz),moving=distance>.049&&!preview
    const walking=MathUtils.smoothstep(distance,.06,.36)
    const stride=moving?Math.sin(t*10.4):0
    if(moving){
      const step=Math.min(distance,dt*1.52)/distance
      move.position.x+=dx*step;move.position.z+=dz*step
    } else move.position.copy(destination)
    const yawTarget=moving?Math.atan2(dx,dz):place.yaw
    move.rotation.y+=Math.atan2(Math.sin(yawTarget-move.rotation.y),Math.cos(yawTarget-move.rotation.y))*Math.min(1,dt*9)
    const seated=(place.seat&&!moving)?1:0
    const pelvis=activity==='movie'?.571:.612
    body.position.y=MathUtils.damp(body.position.y,(seated?pelvis:bodyY(male))+.009*Math.sin(t*2.15)+walking*Math.abs(stride)*.047,10,dt)
    body.rotation.z=Math.sin(t*1.7)*.021 + walking*stride*.044
    body.rotation.x=MathUtils.damp(body.rotation.x,seated?-.066:(moving?.05:0),8,dt)
    const head=rig.head.current
    head.rotation.y=MathUtils.damp(head.rotation.y,(activity==='movie'&&seated?-.28:seated?.23:.26)-.20*walking+Math.sin(t*.72)*.119,8,dt)
    head.rotation.x=(speaking?Math.sin(t*5.2)*.054:Math.sin(t*1.15)*.027)+(activity==='game'&&!moving?.15:0)
    head.rotation.z=Math.sin(t*.96)*(speaking?.085:.056)
    const phase=t%4.71,blink=phase<.17?Math.max(.09,Math.abs(phase-.078)/.081):1
    rig.eyes.forEach(e=>{e.current.scale.y=Math.min(1,blink)})
    rig.pupils.forEach(e=>{e.current.position.x=(activity==='movie'&&seated?-.013:0)+Math.sin(t*.63)*.010})
    listen.current=MathUtils.damp(listen.current,speaking?1:0,12,dt)
    rig.mouth.current.scale.y=1+listen.current*(.65+Math.abs(Math.sin(t*17)*Math.cos(t*7))*1.65)
    const ring=Math.sin(t*3.4),tiny=Math.sin(t*1.68)
    for(let i=0;i<2;i++){
      const side=i===0?-1:1, arm=rig.arms[i].current,elbow=rig.elbows[i].current
      const leg=rig.legs[i].current,knee=rig.knees[i].current
      const act=preview||moving?'room':activity
      let armX=-.15,armZ=side*.19,elbowX=-.13
      if(act==='movie') {armX=-.56;armZ=side*.19;elbowX=-.64+tiny*.078}
      if(act==='cook') {armX=-.55;armZ=side*.25+ring*.18;elbowX=-.94+ring*.33*side}
      if(act==='paint'&&i===1){armX=-1.05+ring*.21;armZ=.83+ring*.12;elbowX=-.65+tiny*.28}
      if(act==='game'){armX=-.67+tiny*.15;armZ=side*.22;elbowX=-.71+ring*.23*(i===0?1:0)}
      if(act==='tea'&&i===1){armX=-.4-Math.max(0,Math.sin(t*1.4))*.65;armZ=.29;elbowX=-.51-tiny*.36}
      if(speaking&&act==='room'&&i===1){armX-=.31;elbowX-=.43+ring*.14}
      arm.rotation.x=MathUtils.damp(arm.rotation.x,armX+.065*tiny+walking*stride*side*.48,9,dt)
      arm.rotation.z=MathUtils.damp(arm.rotation.z,armZ,9,dt)
      elbow.rotation.x=MathUtils.damp(elbow.rotation.x,elbowX,9,dt)
      leg.rotation.x=MathUtils.damp(leg.rotation.x,seated?-1.49:walking*stride*side*.59,11,dt)
      leg.rotation.z=side*.044
      knee.rotation.x=MathUtils.damp(knee.rotation.x,seated?1.41:Math.max(0,walking*stride*side)*.57,11,dt)
    }
  })
  const wide=male?.245:.207
  const shirtBase=over?'#e7c7a6':shirt
  return <group ref={mount} position={place.pos} scale={male?1.035:1}>
    <bone ref={hip} position={[0,bodyY(male),0]}>
      <Ball p={[0,.032,0]} s={[male?.193:.21,.148,.122]} c={pants} shadow/>
      <Ball p={[0,.21,.012]} s={[male?.20:.181,.243,.126]} c={shirtBase} shadow/>
      <Ball p={[0,.378,.02]} s={[wide+.012,.164,.147]} c={shirtBase} shadow/>
      <Ball p={[0,.538,.013]} s={[.08,.125,.083]} c={skin}/>
      <Tube p={[0,.489,.013]} a={.105} b={.135} h={.066} c={shade(shirtBase,'#61464c',.19)}/>
      {hoodie&&<>
        <Ball p={[0,.449,-.092]} s={[.172,.119,.10]} c={shade(shirt,'#282e33',.17)}/>
        {[-1,1].map(s=><Tube key={s} p={[s*.05,.357,.161]} r={[0,0,-s*.13]} a={.009} h={.12} c='#ead2b6'/>)}
        <Box p={[.0,.164,.126]} s={[.205,.09,.028]} c={shade(shirt,'#382b33',.18)} edge={.019}/>
      </>}
      {over&&<>
        <Box p={[0,.234,.139]} s={[.282,.307,.056]} c={shirt} edge={.037}/>
        {[-1,1].map(s=><group key={s} position={[s*.096,.401,.150]}>
          <Box s={[.052,.186,.035]} r={[0,0,s*.14]} c={shirt} edge={.013}/>
          <Ball p={[0,-.059,.024]} s={[.019,.019,.01]} c='#e6ac73'/>
        </group>)}
      </>}
      {outfit==='knit'&&[-.10,-.05,0,.05,.10].map((x,i)=><Box key={i} p={[x,.196,.137-Math.abs(x)*.20]} s={[.011,.28,.009]} edge={.005} c={shade(shirt,'#eed0ac',i%2?.15:.1)}/>)}
      <Head rig={rig} skin={skin} hair={style} hairColor={hairColor} male={male}/>
      {[-1,1].map((side,i)=><React.Fragment key={side}>
        <Arm side={side} index={i} wide={wide} rig={rig} skin={skin} shirt={shirtBase} short={short} activity={activity}/>
        <Leg side={side} index={i} rig={rig} pants={pants} shoe={shoe}/>
      </React.Fragment>)}
    </bone>
  </group>
}

function Film() {
  const title=useRef()
  useFrame(({clock})=>{ if(title.current){const t=clock.elapsedTime;title.current.position.x=.42+Math.sin(t*.92)*.26;title.current.position.y=.12+Math.cos(t*.62)*.033} })
  return <>
    <Table p={[-1.60,.013,.477]} width={1.35} depth={.60} height={.51}/>
    <group position={[-1.91,.73,.60]} rotation={[0,.45,0]}>
      <Box s={[1.06,.61,.09]} c='#272e35' edge={.04} shadow/>
      <Box p={[0,.001,.052]} s={[.97,.519,.019]} c='#485464' glow={.48} edge={.016}/>
      <Ball p={[-.18,.081,.072]} s={[.091,.089,.009]} c='#fdc078' glow={.58}/>
      <Ball p={[-.15,-.167,.076]} s={[.30,.079,.009]} c='#3e7268' r={[0,0,.2]} glow={.35}/>
      <Ball p={[.18,-.127,.074]} s={[.259,.094,.009]} c='#6c907c' r={[0,0,-.22]} glow={.26}/>
      <group ref={title} position={[.42,.12,.076]}><Ball s={[.013,.018,.009]} c='#f3dbb7' glow={.48}/></group>
      <Box p={[0,-.193,.076]} s={[.22,.009,.012]} c='#ead2a2' glow={.24}/>
      <Box p={[0,-.224,.076]} s={[.16,.009,.012]} c='#ead2a2' glow={.24}/>
    </group>
    <group position={[-1.10,.59,.65]}>
      <Tube p={[0,.08,0]} a={.16} b={.105} h={.15} c='#c17557'/>
      {Array.from({length:11},(_,i)=><Ball key={i} p={[Math.sin(i*2.39)*.101,.153+.036*Math.cos(i*1.25),Math.cos(i*2.39)*.106]} s={[.044,.036,.042]} c={['#f5d6a5','#f1e0aa','#cb9f67'][i%3]}/>)}
    </group>
    <pointLight position={[-1.41,.84,.69]} color='#aac8e4' intensity={2.25} distance={2.8} decay={2}/>
  </>
}
function Cooking() {
  const veg=useRef()
  useFrame(({clock})=>{if(veg.current)veg.current.rotation.z=.10*Math.sin(clock.elapsedTime*2.8)})
  return <>
    <Table p={[1.42,.012,.67]} width={1.48} depth={.75} height={.87} c='#c8986d'/>
    <Box p={[1.16,.939,.66]} s={[.47,.038,.31]} c='#8e5e47' edge={.021}/>
    <group ref={veg} position={[1.124,.98,.642]}>
      <Tube p={[0,.016,0]} r={[0,0,Math.PI/2+.24]} a={.034} b={.052} h={.22} c='#d48051'/>
      <Ball p={[-.11,.037,.006]} s={[.046,.028,.025]} c='#79957d' r={[0,0,-.4]}/>
      {[1,2,3].map(i=><Tube key={i} p={[i*.07-.085,.005,.092]} a={.028} b={.026} h={.021} c='#e39a5d'/>)}
    </group>
    <Tube p={[1.8,1.008,.63]} a={.152} b={.11} h={.148} c='#54696a' metal={.24}/>
    <Tube p={[1.8,1.081,.63]} a={.137} b={.133} h={.025} c='#d7a47a' metal={.25}/>
    <Ball p={[1.80,1.112,.63]} s={[.043,.036,.039]} c='#8b583e'/>
    <Box p={[1.955,1.049,.63]} s={[.099,.04,.05]} c='#ac7750' edge={.01}/>
    <Box p={[1.645,1.049,.63]} s={[.099,.04,.05]} c='#ac7750' edge={.01}/>
    <Pot p={[2.02,.918,.39]} size={.51} c='#ac6d5f'/>
  </>
}
function Painting() {
  return <group position={[.64,.015,.52]} rotation={[0,-.18,0]}>
    {[-1,1].map(side=><Box key={side} p={[side*.29,.86,0]} s={[.044,1.72,.045]} r={[-.14,0,-side*.16]} c='#956446' edge={.009}/>)}
    <Box p={[0,.77,-.32]} s={[.049,1.55,.055]} r={[.31,0,0]} c='#9c6a49' edge={.009}/>
    <Box p={[0,.73,.19]} s={[.9,.083,.15]} c='#ba8057' edge={.017} shadow/>
    <group position={[0,1.218,.17]} rotation={[-.14,0,0]}>
      <Box s={[.795,.91,.047]} c='#d7aa82' edge={.014} shadow/>
      <Box p={[0,0,.033]} s={[.753,.871,.032]} c='#ebd1ac' edge={.011}/>
      <Ball p={[-.101,.116,.056]} s={[.158,.213,.008]} r={[0,0,-.6]} c='#bd735b'/>
      <Ball p={[.128,.1,.057]} s={[.11,.243,.008]} r={[0,0,-.89]} c='#d49f6b'/>
      <Ball p={[-.067,-.09,.057]} s={[.14,.28,.009]} r={[0,0,-.82]} c='#77937b'/>
      <Ball p={[.126,-.22,.06]} s={[.131,.087,.009]} r={[0,0,.42]} c='#557a72'/>
      <Ball p={[-.085,-.219,.06]} s={[.09,.121,.009]} r={[0,0,.30]} c='#aa7d67'/>
    </group>
    <Ball p={[.46,.794,.211]} s={[.22,.027,.136]} c='#b8875f'/>
    {['#b96457','#e2b974','#5f8575','#ebe0b4'].map((c,i)=><Ball key={c} p={[.35+i*.066,.822,.21+Math.sin(i*2)*.034]} s={[.031,.014,.028]} c={c}/>)}
  </group>
}
function BoardGame() {
  return <>
    <Table p={[-.24,.015,.59]} width={1.55} depth={.86} height={.59}/>
    <group position={[-.25,.67,.59]} rotation={[0,.10,0]}>
      <Box s={[.80,.055,.65]} c='#9c614a' edge={.021}/>
      <Box p={[0,.031,0]} s={[.718,.014,.567]} c='#e5c494'/>
      {Array.from({length:24},(_,i)=>{
        const x=i%6,z=Math.floor(i/6)
        return <Box key={i} p={[(x-2.5)*.11,.041,(z-1.5)*.127]} s={[.106,.013,.117]} c={(x+z)%2?'#bd8c68':'#e7c791'}/>
      })}
      {[[-.27,.125,'#9b574f'],[-.05,.125,'#9b574f'],[.065,.125,'#9b574f'],[-.164,.00,'#55746b'],[.052,-.121,'#55746b'],[.25,-.121,'#55746b'],[.16,-.121,'#55746b']].map(([x,z,c],i)=>
        <group key={i} position={[x,.055,z]}><Tube p={[0,.02,0]} a={.038} h={.031} c={c}/><Ball p={[0,.049,0]} s={[.034,.027,.034]} c={c}/></group>)}
    </group>
    <group position={[-.56,.017,-.405]}>
      <Box p={[0,.435,0]} s={[.59,.138,.57]} c='#b38059' edge={.05} shadow/>
      <Box p={[0,.739,-.24]} s={[.58,.65,.085]} c='#b38059' edge={.035}/>
      {[-1,1].map(s=><React.Fragment key={s}><Box p={[s*.24,.215,-.225]} s={[.066,.432,.085]} c='#936a4e' edge={.012}/><Box p={[s*.24,.215,.225]} s={[.066,.432,.085]} c='#936a4e' edge={.012}/></React.Fragment>)}
    </group>
    <Cup p={[.35,.648,.75]} c='#bc765f' scale={.82}/>
  </>
}
function Tea() {
  return <group position={[1.39,.01,.47]}>
    <Tube p={[0,.66,0]} a={.62} h={.092} c='#b4825d' shadow/>
    <Tube p={[0,.34,0]} a={.066} b={.095} h={.64} c='#8e6550' shadow/>
    <Tube p={[0,.048,0]} a={.29} b={.33} h={.09} c='#9b6d50' shadow/>
    <Cup p={[-.31,.707,.069]} c='#ebcda8' scale={1.12} steam/>
    <Cup p={[.35,.707,.03]} c='#72958d' scale={.96} steam/>
    <group position={[.01,.70,-.09]}>
      <Ball p={[0,.142,0]} s={[.162,.125,.146]} c='#8bb1a5' shadow/>
      <Tube p={[0,.249,0]} a={.10} b={.112} h={.04} c='#739487'/>
      <Ball p={[0,.286,0]} s={[.038,.036,.036]} c='#dca877'/>
      <Tube p={[-.173,.173,0]} a={.032} b={.047} h={.13} r={[0,0,.95]} c='#8bb1a5'/>
      <mesh position={[.148,.161,0]}><torusGeometry args={[.067,.016,9,21]}/><Material color='#8bb1a5'/></mesh>
    </group>
    <Tube p={[.078,.714,.307]} a={.101} h={.015} c='#e9cfaa'/>
    {[-.018,.032,.078].map((x,i)=><Ball key={i} p={[x+.044,.739,.306+Math.cos(i*2)*.039]} s={[.036,.016,.034]} c='#b47b56'/>)}
  </group>
}
const ACTIONS={movie:Film,cook:Cooking,paint:Painting,game:BoardGame,tea:Tea}
function Camera({preview,activity}) {
  const {size,camera,invalidate}=useThree()
  const focus=useRef(null)
  const wanted=useRef(new Vector3())
  const ideal=useRef(new Vector3())
  const settings=preview?PREVIEW:STATIONS[activity]||STATIONS.room
  useEffect(()=>{
    // Demand rendering is not used; invalidate also ensures that a resize paints immediately.
    invalidate()
  },[invalidate,size.width,size.height])
  useFrame((_,dt0)=>{
    const dt=Math.min(.05,dt0)
    const s=settings.cam
    wanted.current.set(...s)
    const fresh=!focus.current
    if(fresh) focus.current=wanted.current.clone()
    else focus.current.lerp(wanted.current,1-Math.exp(-dt*5))
    const f=focus.current
    const portrait=size.width<440
    ideal.current.set(f.x+(preview?1.18:(portrait?2.12:2.55)),
      f.y+(preview?.58:1.75),f.z+(preview?5.0:6.55))
    if(fresh)camera.position.copy(ideal.current)
    else camera.position.lerp(ideal.current,1-Math.exp(-dt*5))
    camera.lookAt(f)
    const z=Math.min(size.width/settings.zoom,size.height/(preview?2.56:2.96))
    const smooth=fresh?z:MathUtils.damp(camera.zoom,z,9,dt)
    if(Math.abs(smooth-camera.zoom)>.0005){camera.zoom=Math.max(.1,smooth);camera.updateProjectionMatrix()}
  })
  return null
}
function Lights({preview,movie}) {
  return <>
    <ambientLight color={movie?'#b8c5d5':'#dccdb7'} intensity={movie?.62:.87}/>
    <hemisphereLight args={[movie?'#8facc6':'#f6dcc0',movie?'#5c5261':'#937060',movie?.9:1.60]}/>
    <directionalLight castShadow position={[1.2,5.9,3.8]} intensity={movie?1.18:2.65} color={movie?'#aabde3':'#ffe4bf'}
      shadow-mapSize-width={1024} shadow-mapSize-height={1024}
      shadow-camera-left={-4.1} shadow-camera-right={4.1} shadow-camera-top={4.2} shadow-camera-bottom={-4.2}
      shadow-normalBias={.041} shadow-bias={-.00035} shadow-radius={4}/>
    <directionalLight position={[-3,2.1,1]} intensity={preview?1.8:.94} color='#a5d2c8'/>
    <directionalLight position={[.2,2.9,-2.9]} intensity={preview?1.8:1.25} color='#e5b29d'/>
  </>
}
export default function Room({avatar,activity='room',speaking=false,preview=false}) {
  const Action=preview?null:ACTIONS[activity]
  const lost=useRef()
  return <div className="companion-canvas" style={{width:'100%',height:'100%',overflow:'hidden'}} role="img"
    aria-label={preview?'Тривимірний персонаж':`Тривимірна кімната: ${{room:'дім',movie:'кіно',cook:'кухня',paint:'малювання',game:'настільна гра',tea:'чай'}[activity]||'дім'}`}>
    <Canvas orthographic shadows="soft" camera={{position:[2,3,7],zoom:100,near:.1,far:60}} dpr={[1,1.35]}
      style={{width:'100%',height:'100%',touchAction:'auto'}}
      gl={{alpha:false, antialias:true, powerPreference:'high-performance'}}
      fallback={<div style={{display:'grid',placeItems:'center',height:'100%',background:'#36534e',color:'#f8e6ce',padding:'1rem',textAlign:'center'}}>3D недоступне в цьому браузері. Чат і налаштування залишаються доступними.</div>}
      onCreated={({gl})=>{
        const el=gl.domElement
        if(lost.current) return
        lost.current=true
        el.addEventListener('webglcontextlost',e=>e.preventDefault(),{passive:false})
      }}>
      <Camera preview={preview} activity={activity}/>
      <Lights preview={preview} movie={activity==='movie'&&!preview}/>
      <Stage preview={preview} activity={activity}/>
      <Avatar avatar={avatar} activity={activity} speaking={speaking} preview={preview}/>
      {Action&&<Action/>}
    </Canvas>
  </div>
}
