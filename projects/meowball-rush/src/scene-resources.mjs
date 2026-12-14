// Ownership follows object identity, not material/mesh names. A GLB clone
// can borrow its geometry and map but carry an instance-specific material.
const shared = new WeakSet();
export function keepShared(resource) {
  shared.add(resource);
  return resource;
}

export function collectResources(roots, resources = new Set()) {
  for (const root of roots) root?.traverse(node => {
    if (node.isInstancedMesh) resources.add(node); // owns instance buffers
    if (node.skeleton) resources.add(node.skeleton); // owns its bone texture
    if (node.geometry && !node.isSprite) resources.add(node.geometry);
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material || resources.has(material)) continue;
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  return resources;
}

export function releaseOwned(roots, templates = {}, detached = new Set()) {
  const borrowed = collectResources(Object.values(templates).map(model => model.scene));
  for (const resource of collectResources(roots, detached)) {
    if (!shared.has(resource) && !borrowed.has(resource)) resource.dispose();
  }
  detached.clear();
}
