// Painted world layers. No colliders or simulation state; every object belongs
// to this course's resource tree. Motion uses the same clock as the landmarks.
import * as THREE from 'three';

export function tintGeometry(geometry, color) {
  const linear = new THREE.Color(color);
  const values = new Uint8Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < values.length; i += 3) {
    values[i] = Math.round(linear.r * 255);
    values[i + 1] = Math.round(linear.g * 255);
    values[i + 2] = Math.round(linear.b * 255);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(values, 3, true));
  return geometry;
}

// Keep the Three toon lighting path (including directional shadow maps) and
// paint the highlights in linear space before the shared output/bloom passes.
export function paintedToon(material, kind = 'rim', clock) {
  material.customProgramCacheKey = () => 'painted-' + kind;
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 paintPos;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npaintPos=(modelMatrix*vec4(transformed,1.)).xyz;');
    let pigment = '';
    if (kind === 'grass') pigment = `
      vec2 p = paintPos.xz;
      float field = sin(p.x*.43+sin(p.y*.7))+sin(p.y*.61+p.x*.13)+.45*sin(dot(p,vec2(2.1,1.3)));
      float light = smoothstep(-1.1,1.4,field);
      vec2 dab = p*vec2(3.9,7.4);
      dab.x += floor(dab.y)*.47 + .28*sin(dab.y*.62);
      vec2 brush = fract(dab) - .5;
      float seed = fract(sin(dot(floor(dab),vec2(7.18,1.63)))*542.72);
      float leaf = 1.-smoothstep(.26,.45,length(vec2(brush.x,brush.y*2.2+brush.x)) + .25*length(fwidth(dab)));
      diffuseColor.rgb *= mix(vec3(.42,.78,.99),vec3(1.01,1.15,.81),light);
      diffuseColor.rgb += leaf*(seed-.37)*vec3(.47,.35,.11);
    `;
    if (kind === 'brook') {
      shader.uniforms.sunTime = clock;
      pigment = `
        vec2 w = paintPos.xz;
        float t = sunTime*.9;
        float riffle = sin(4.*w.y + sin(1.7*w.x+t)+t*2.) + sin(5.*w.y-w.x+t*1.1);
        float glint = smoothstep(1.58,1.91,riffle);
        diffuseColor.rgb = mix(vec3(.022,.47,.57),vec3(.084,.84,.63),.5+.5*sin(w.x+sin(w.y+t)));
        totalEmissiveRadiance += vec3(1.2,1.15,.92)*glint;
      `;
    }
    shader.fragmentShader = 'varying vec3 paintPos; uniform float sunTime;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + pigment)
      .replace('#include <opaque_fragment>', `
        float edge=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.);
        outgoingLight += vec3(.28,.205,.09)*edge*smoothstep(-.32,.68,normal.y+.45*normal.x);
        #include <opaque_fragment>
      `);
  };
  return material;
}

const TAU = Math.PI * 2;
function batch(parent, name, geometry, material, silhouettes) {
  const group = new THREE.InstancedMesh(geometry, material, silhouettes.length);
  group.name = name;
  // Group origins are the cloud floor / valley floor, never the rolling ball.
  group.position.y = -40;
  const transform = new THREE.Object3D();
  silhouettes.forEach(([color, x, y, z, w, h, d, yaw = 0], i) => {
    transform.position.set(x, y - group.position.y, z);
    transform.rotation.y = yaw;
    transform.scale.set(w, h, d);
    transform.updateMatrix();
    group.setMatrixAt(i, transform.matrix);
    group.setColorAt(i, new THREE.Color(color));
  });
  parent.add(group);
  return group;
}

function panorama(track, sky) {
  const night = track.id === 'aurora' || track.worldType === 'cosmic_warp';
  const home = track.worldType === 'indoor_home';
  const colors = night ? [0x36326b, 0xab9ce6, 0x706495, 0x6878b7, 0xb6cfee]
    : home ? [0x549eea, 0xffe1b2, 0x729c94, 0xa2c6a2, 0xfff5ec]
      : [0x1687de, 0x9ce9ff, 0x3cb39a, 0x80d390, 0xfffbef];
  sky.material.uniforms.uTop.value.setHex(colors[0]);
  sky.material.uniforms.uBottom.value.setHex(colors[1]);
  sky.material.uniforms.uNight.value = Number(night);
  sky.renderOrder = -5;
  sky.material.fragmentShader = `
    uniform vec3 uTop, uBottom;
    uniform float uNight;
    varying vec3 vDir;
    void main() {
      vec3 d=normalize(vDir);
      float glow=max(dot(d,normalize(vec3(-.49,.34,-1.))),0.);
      vec3 c=mix(uBottom,uTop,smoothstep(-.2,.53,d.y));
      c += (1.-uNight)*vec3(1.,.79,.43)*(.5*pow(glow,16.)+1.7*pow(glow,450.));
      gl_FragColor=vec4(c,1.);
    }
  `;
  // Far-field artwork follows the sky, never the player path. Reserve the
  // last sliver of depth for overlapping silhouettes so they cannot hide
  // playable geometry, even on kilometre-long rolling courses.
  const ink = new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 pigment;
      void main(){
        vec3 n=normalize(mat3(instanceMatrix)*normal);
        float nl=dot(n,normalize(vec3(.6,.95,.35)));
        vec3 light=mix(vec3(.52,.69,.87),vec3(.98,1.,.99),smoothstep(-.10,.08,nl));
        light+=.17*smoothstep(.68,.72,nl);
        vec4 clip=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        pigment=instanceColor*light+vec3(.07,.145,.22)*smoothstep(58.,144.,clip.w);
        clip.z=(.99994+clip.w*.00000026)*clip.w;
        gl_Position=clip;
      }`,
    fragmentShader:'varying vec3 pigment; void main(){gl_FragColor=vec4(pigment,1.);}'
  });
  const hills = [], clouds = [], roots = [], gardens = [];
  const random = i => .5 + .5 * Math.sin(32.721 * i + track.index * 2);
  for (let i = 0; i < 44; i++) {
    const a = TAU * (i % 22 + (i < 22 ? 0 : .5)) / 22;
    const r = i < 22 ? 112 : 79, x = r * Math.sin(a), z = r * Math.cos(a);
    const rise = (i < 22 ? 25 : 18) + random(i) * 19;
    hills.push([i < 22 ? colors[2] : colors[3], x, -26, z, 23 + random(i + 5) * 13, rise, 17, a]);
    const height = i < 22 ? 8 + random(i + 7) * 22 : -24 + random(i + 3) * 12;
    for (let k = -2; k <= 2; k++) {
      const dy = 4 + random(i * 5 + k) * 7 - Math.abs(k) * 1.45;
      clouds.push([colors[4], x + Math.cos(a) * k * 6, height, z - Math.sin(a) * k * 6, 9, dy, 7, a]);
    }
    if (i % 4 === 2) {
      const xx = x*.72, zz = z*.72, yy = 11 + random(i+4)*11, s = 2 + random(i+1)*3;
      roots.push([night?0x7565ab:0xae7965, xx, yy-s*.69, zz, s, s*1.4, s]);
      gardens.push([colors[3], xx, yy, zz, s*1.08, s*.32, s]);
      for (let k = -1; k <= 1; k++) {
        gardens.push([k ? colors[2] : night ? 0xe5bdff : 0xffb783, xx+k*s*.45, yy+s*.37, zz, s*.28, s*(k?.52:.88), s*.34]);
      }
    }
  }
  const round = new THREE.SphereGeometry(1,16,10);
  const far = [
    batch(sky,'painted-foothills',round,ink,hills),
    batch(sky,'cloud-ocean',round,ink,clouds),
    batch(sky,'island-basalt',new THREE.ConeGeometry(1,1,8).rotateX(Math.PI),ink,roots),
    batch(sky,'island-gardens',round,ink,gardens)
  ];
  far.forEach(node => node.renderOrder = -4);
  return far[1];
}

// Sweep soft leaf shapes over the bridge and the actual W2 boost sensors.
// No synthetic boosts or lane changes. One instance buffer for all ten trails.
function willowGuides(track, world) {
  const bridge = track.routes.find(route=>route.id==='brook-bridge');
  const targets = [...track.boosts];
  if (bridge) {
    const first=bridge.points[0];
    targets.push({...first, fx:first.x-track.start.x, fz:first.z-track.start.z});
  }
  if (!targets.length) return;
  const leaf = new THREE.OctahedronGeometry(1,0);
  const material = new THREE.MeshBasicMaterial({transparent:true, opacity:.8,depthWrite:false});
  const flow = new THREE.InstancedMesh(leaf,material,targets.length*14);
  flow.name = 'willow-guides';
  flow.frustumCulled = false;
  const transform = new THREE.Object3D();
  const paths = targets.map(target => {
    const d=Math.hypot(target.fx,target.fz)||1;
    return {...target,dx:target.fx/d,dz:target.fz/d};
  });
  for (let i=0;i<flow.count;i++) {
    flow.setColorAt(i, new THREE.Color(i%3 ? 0xffe05c : 0xadf786).multiplyScalar(1.42));
  }
  world.add(flow);
  return time => {
    paths.forEach(({x,y,z,dx,dz,role},n) => {
      for (let i=0;i<14;i++) {
        const phase = 2.4*i+n, t = (time*.25+i/14)%1;
        const drift = (Math.sin(phase)*1.5 + Math.sin(phase+time*2)*.6) * (1-t);
        const length = (role==='skill'?5:11)*(1-t);
        transform.position.set(x-dx*length+dz*drift, y+.24+2.6*(1-t)+.27*Math.sin(phase+time*3),z-dz*length-dx*drift);
        transform.rotation.set(time+phase,Math.atan2(dx,dz),Math.sin(phase+time*2)*.45);
        const s = Math.sin(t*Math.PI)*(i%3?.074:.15);
        transform.scale.set(.47*s,.24*s,s);
        transform.updateMatrix();
        flow.setMatrixAt(n*14+i,transform.matrix);
      }
    });
    flow.instanceMatrix.needsUpdate = true;
  };
}

export function paintWorld(track, world, dynamic) {
  const cloud = dynamic.sky && panorama(track, dynamic.sky);
  const guides = track.id==='academy' && willowGuides(track, world);
  const clock = {value:0};
  world.traverse(node => {
    if(node.name==='fall-water-surface') paintedToon(node.material,'brook',clock);
    if(node.name==='grounded-terrain'||node.name==='flower-meadow-catch') {
      if(!node.material.userData.watercolor) {
        node.material = paintedToon(node.material.clone(),'grass');
        node.material.userData.watercolor=true;
      }
    }
  });
  dynamic.paintTime = time => {
    clock.value=time;
    if(cloud) cloud.position.x=Math.sin(time*.064)*2.3;
    if(guides) guides(time);
  };
  dynamic.paintTime(0);
}
