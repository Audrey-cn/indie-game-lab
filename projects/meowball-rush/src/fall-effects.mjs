import * as THREE from 'three';
import {createSpray} from './magic-effects.mjs';
export {advanceBursts as updateFallEffects} from './magic-effects.mjs';

export function createFallEffect(parent, zone, at) {
  const color = zone.type === 'water' ? 0x85ecff : zone.variant === 'snow' ? 0xecfaff
    : zone.type === 'bush' ? 0x92cd68 : zone.type === 'indoor' ? 0xd7ad7c
    : zone.variant === 'starlight' ? 0xffd98a : 0xf0e5ff;
  return createSpray(parent, zone, at, color);
}

// One stage-owned marker. It has no collision and only appears while the
// bubble is being recalled. The HUD gives bearing/distance outside the view.
export function updateLandingPreview(parent, marker, ball, checkpoint) {
  const recall = ball.fallRecovery;
  if (!recall) {
    if (marker) marker.visible = false;
    return marker;
  }
  if (!marker) {
    const material = new THREE.MeshBasicMaterial({ color:0xffdf87, transparent:true,
      depthWrite:false, side:THREE.DoubleSide });
    marker = new THREE.Mesh(new THREE.RingGeometry(.64,.72,36),material);
    marker.name = 'recall-landing';
    marker.rotation.x = -Math.PI / 2;
    marker.userData.cameraOcclusionIgnore = true;
    parent.add(marker);
  }
  const t = recall.elapsed / recall.duration;
  marker.visible = true;
  marker.position.set(checkpoint.x,checkpoint.y+.065,checkpoint.z);
  marker.scale.setScalar(1 + .45*(1-t));
  marker.material.opacity = .86 - .28*Math.cos(t*4*Math.PI);
  return marker;
}
