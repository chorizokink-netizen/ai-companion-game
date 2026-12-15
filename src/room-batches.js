import {Box3, Frustum, Matrix4, Mesh, Vector3} from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Preserve movable set pieces and transparent sorting. Opaque meshes share
// draw calls only when they use the same material and are in the same zone.
export function batchRoomFurniture(scene, movable) {
  scene.updateMatrixWorld(true)
  const inverse = scene.matrixWorld.clone().invert()
  const transform = new Matrix4()
  const center = new Vector3()
  const buckets = new Map()
  scene.traverse(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || !mesh.visible ||
        Array.isArray(mesh.material) || mesh.material.transparent || mesh.geometry.groups.length) return
    for (let node = mesh; node !== scene; node = node.parent) {
      if (!node.visible || movable.has(node.name)) return
    }
    mesh.geometry.computeBoundingBox()
    const bounds = mesh.geometry.boundingBox
    bounds.getCenter(center).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse)
    const key = [mesh.material.id, Math.floor(center.x / 2.8), Math.floor(center.z / 2.8)].join(':')
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(mesh)
  })
  const owned = []
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue
    const parts = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(
      transform.multiplyMatrices(inverse, mesh.matrixWorld)))
    const geometry = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    if (!geometry) continue
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const batch = new Mesh(geometry, meshes[0].material)
    batch.name = 'StaticFurnitureBatch'
    meshes.forEach(mesh => { mesh.visible = false })
    scene.add(batch)
    owned.push(geometry)
  }
  return owned
}

export function buildRoomVisibility(scene) {
  // At a fixed station the camera only changes on resize; use an aggregate
  // world-space box per furniture node, then skip the whole subtree.
  const entries = scene.children.map(object => [object, object.visible])
    .filter(([object, visible]) => visible && (object.isMesh || object.children.length))
    .map(([object]) => ({object, bounds:new Box3()}))
  const frustum = new Frustum()
  const viewProjection = new Matrix4()
  return camera => {
    scene.updateWorldMatrix(true, true)
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const {object, bounds} of entries) {
      bounds.setFromObject(object).expandByScalar(.04)
      object.visible = frustum.intersectsBox(bounds)
    }
  }
}
