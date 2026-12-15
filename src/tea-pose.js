import {AnimationClip} from 'three'

const seatedClips = new WeakMap()
const legs = /^(Root|Hips|[LR]_(Thigh|Shin|Foot|Toe))\./
const leftArm = /^L_(Clavicle|UpperArm|Forearm|Hand|Thumb_\d|Index_\d|Middle_\d|Ring_\d|Pinky_\d)\./

// Both clips were authored on the same rest rig. Seat the pelvis, plant the
// feet and rest the left hand on the thigh without changing the drinking arm.
export function makeSeatedTea(animations) {
  if (seatedClips.has(animations)) return seatedClips.get(animations)
  const tea = animations.find(a => a.name === 'drink_tea')
  const sit = animations.find(a => a.name === 'sit_sofa')
  if (!tea || !sit) return tea
  const rest = new Map(sit.tracks.map(t => [t.name,t]))
  const tracks = tea.tracks.map(track => {
    if (!legs.test(track.name) && !leftArm.test(track.name)) return track.clone()
    const source = rest.get(track.name)
    if (!source) return track.clone()
    const retimed = source.clone()
    retimed.scale(tea.duration / sit.duration)
    return retimed
  })
  const clip = new AnimationClip(tea.name, tea.duration, tracks)
  seatedClips.set(animations, clip)
  return clip
}
