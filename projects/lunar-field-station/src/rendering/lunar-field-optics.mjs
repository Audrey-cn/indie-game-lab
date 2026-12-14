import * as THREE from "three";

export const MOON_GRAVITY = 1.62;
export const ballisticHeight = (y, vy, t) => Number((y + vy*t - 0.5*MOON_GRAVITY*t*t).toFixed(8));

export function surveyTicks(radius, { count = 24, span = radius * 0.075, color = 0xa0aaa7, opacity = 0.72 } = {}) {
  const positions = [];
  for (let i = 0; i < count; i++) {
    const angle = i * Math.PI*2/count, major = i % 4 === 0;
    const x = Math.cos(angle), y = Math.sin(angle), r = radius - span * (major ? 1.65 : 0.75);
    positions.push(x*r,y*r,0,x*radius,y*radius,0);
  }
  const mesh = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position",
    new THREE.Float32BufferAttribute(positions,3)),new THREE.LineBasicMaterial({
    color, transparent:true, opacity, depthWrite:false,
  }));
  mesh.name = "etched survey graduations";
  return mesh;
}

// Fixed reservoir of divergent, low ballistic trajectories. The exhaust ground
// footprint is moving grains, not a solid additive ring or volume pass.
export function groundDustFan({ count = 108, spread = 1 } = {}) {
  const values = new Float32Array(count*3);
  const params = new Float32Array(count*3);
  const fract = n => n - Math.floor(n);
  for (let i=0;i<count;i++) {
    const angle = i*2.39996323;
    values.set([Math.cos(angle),0,Math.sin(angle)],i*3);
    params.set([fract((i+1)*0.41421356),fract((i+1)*0.61803399),fract((i+1)*0.30277564)],i*3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.BufferAttribute(values,3));
  geo.setAttribute("grain",new THREE.BufferAttribute(params,3));
  const mat = new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{uAge:{value:0},uPower:{value:0},uSpread:{value:spread}},
    vertexShader: /* glsl */ `
      attribute vec3 grain;
      uniform float uAge,uPower,uSpread;
      varying float opacity;
      void main() {
        float time=max(0.0,uAge-0.18*grain.y);
        float life=0.39+grain.y*0.47;
        float span=0.25+grain.x*0.70+time*(3.4+5.2*grain.x)*uSpread;
        float y=0.021 + (0.27+grain.z*0.57)*time-0.81*time*time;
        vec4 eye=modelViewMatrix*vec4(position.x*span,max(0.009,y),position.z*span,1.0);
        opacity=uPower*(1.0-smoothstep(life*0.34,life,time))*(0.28+0.64*grain.z)*step(0.001,time);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((7.0+grain.z*12.0)/max(1.2,-eye.z),1.0,6.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float opacity;
      void main() {
        float g=1.0-smoothstep(0.10,0.49,length(gl_PointCoord-0.5));
        gl_FragColor=vec4(0.63,0.58,0.50,g*opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.Points(geo,mat);
  mesh.name="ballistic touchdown regolith fan";
  mesh.visible=false;
  mesh.frustumCulled=false;
  return {mesh,update(age,power){mat.uniforms.uAge.value=age;mat.uniforms.uPower.value=power;}};
}
