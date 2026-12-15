import {Quaternion, Vector3} from 'three'

const baked = new WeakMap()
const headDown = new Quaternion().setFromAxisAngle(new Vector3(1,0,0), .37)

/** Preserve the movie loop, but calibrate the tilted head to the screen height. */
export function makeMovieWatch(clip){
  if(!clip)return clip
  if(baked.has(clip))return baked.get(clip)
  const result=clip.clone()
  result.name='watch_movie_screen'
  const head=result.tracks.find(track=>track.name==='Head.quaternion')
  if(head){
    const q=new Quaternion()
    for(let i=0;i<head.values.length;i+=4){
      q.fromArray(head.values,i).multiply(headDown).normalize().toArray(head.values,i)
    }
  }
  baked.set(clip,result)
  return result
}
