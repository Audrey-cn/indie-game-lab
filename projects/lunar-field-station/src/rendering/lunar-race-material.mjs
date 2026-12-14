import * as THREE from "three";

const smooth=(x,a,b)=>THREE.MathUtils.smoothstep(x,a,b);
const mod=(x,y)=>((x%y)+y)%y;

// A CPU reference for the broad material masks. Dimensions are track metres.
export function sampleRaceSteel(x,s,grain=0.5,section=5.2) {
  const a=Math.abs(x);
  const joint=1-smooth(Math.abs(mod(s+section/2,section)-section/2),0.018,0.074);
  const guide=1-smooth(a,0.48,0.90), dust=smooth(a,5.62,7.38);
  const polish=(1-smooth(Math.abs(a-3.25),0.36,1.22))*(1-joint)*(1-dust);
  const matte=Math.max(joint,guide,dust);
  return {
    roughness: THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.51+0.10*grain,0.205+0.044*grain,polish),0.79+0.08*grain,matte),
    metalness: THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.61,0.91,polish),0.34,matte),
    polish,
  };
}

function microMaps(loopLength) {
  const n=128,tau=2*Math.PI;
  const field=new Float32Array(n*n);
  const orm=new Uint8Array(n*n*4), normal=new Uint8Array(n*n*4);
  const uvWrap=(i,j)=>((j+n)%n)*n+(i+n)%n;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=x/n,v=y/n,k=y*n+x;
    const tool=0.44*Math.sin(tau*(17*u+0.048*Math.sin(tau*3*v)))+0.15*Math.sin(tau*(37*u+v));
    const wave=0.34*Math.sin(tau*(4*u+4*v))*Math.sin(tau*(4*u-4*v));
    const pores=0.14*Math.cos(tau*(44*u-33*v))*Math.sin(tau*(39*u+24*v));
    field[k]=tool+wave+pores;
    orm.set([Math.round(255*(0.51+0.38*field[k])),Math.round(255*(0.50+0.23*field[k])),
      Math.round(255*(0.61-0.13*wave+0.11*tool)),255],4*k);
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const dx=(field[uvWrap(x+1,y)]-field[uvWrap(x-1,y)])*0.54;
    const dy=(field[uvWrap(x,y+1)]-field[uvWrap(x,y-1)])*0.37;
    const length=Math.hypot(dx,dy,1);
    normal.set([Math.round(127.5*(1-dx/length)),Math.round(127.5*(1-dy/length)),Math.round(127.5*(1+1/length)),255],4*(y*n+x));
  }
  const create=(bytes,name)=>{
    const t=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
    t.name=name;t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.repeat.set(2.18,Math.max(1,Math.round(loopLength*1.26))/loopLength);
    t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
    t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;
    return t;
  };
  return [create(orm,"race-steel / roughness G, metalness B"),create(normal,"race-steel / tooling normal")];
}

export function createRaceDeckMaterial(track) {
  const { mapDef,totalLen }=track;
  const [orm,normal]=microMaps(totalLen);
  const segments=Math.round(totalLen/5.2), gate=track.frames[0];
  const pulse={value:0}, gateSignal={value:0}, grade={value:2};
  const material=new THREE.MeshPhysicalMaterial({
    side:THREE.DoubleSide,color:0xffffff,roughness:1,metalness:1,
    roughnessMap:orm,metalnessMap:orm,normalMap:normal,normalScale:new THREE.Vector2(0.58,0.58),
    clearcoat:0.28,clearcoatRoughness:0.31,envMapIntensity:1.08,
  });
  material.name="maglev deck / roughness-mapped brushed alloy";
  material.userData.ownedTextures=[orm,normal];
  const tone=mapDef.id==="gauntlet"?0.50:mapDef.id==="antigrav"?-0.42:0;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      raceLoop:{value:totalLen},raceSection:{value:totalLen/segments},raceTone:{value:tone},
      racePulse:pulse,raceGateSignal:gateSignal,raceGrade:grade,
      raceGateP:{value:gate.p},raceGateT:{value:gate.T},raceGateR:{value:gate.R},raceGateU:{value:gate.U},
    });
    shader.vertexShader=shader.vertexShader.replace("#include <common>","#include <common>\nvarying vec2 raceDeck; varying vec3 raceWorld;")
      .replace("#include <begin_vertex>","#include <begin_vertex>\nraceDeck=uv; raceWorld=(modelMatrix*vec4(transformed,1.0)).xyz;");
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>", /* glsl */`
      #include <common>
      varying vec2 raceDeck; varying vec3 raceWorld;
      uniform float raceLoop,raceSection,raceTone,racePulse,raceGateSignal,raceGrade;
      uniform vec3 raceGateP,raceGateT,raceGateR,raceGateU;
      float raceStroke(float dist,float width){
        return 1.0-smoothstep(width,width+max(0.002,fwidth(dist)),dist);
      }
    `).replace("#include <color_fragment>", /* glsl */`
      #include <color_fragment>
      float raceX=abs(raceDeck.x), raceS=raceDeck.y;
      float raceJoint=abs(fract(raceS/raceSection+0.5)-0.5)*raceSection;
      float jointShade=raceStroke(raceJoint,0.018);
      float jointMatte=1.0-smoothstep(0.018,0.074,raceJoint);
      float guideMatte=1.0-smoothstep(0.48,0.90,raceX), apron=smoothstep(5.62,7.38,raceX);
      float raceWear=(1.0-smoothstep(0.36,1.22,abs(raceX-3.25)))*(1.0-jointMatte)*(1.0-apron);
      float matte=max(max(jointMatte,guideMatte),apron);
      vec4 raceSteel=texture2D(roughnessMap,vRoughnessMapUv);
      vec2 lattice=vec2(raceDeck.x*8.2,raceS/raceSection*39.0);
      vec2 bars=abs(fract(vec2(lattice.x+lattice.y,lattice.y-lattice.x)+0.5)-0.5);
      float tread=(raceStroke(bars.x,0.061)+raceStroke(bars.y,0.061))*
        (1.0-smoothstep(0.42,1.46,max(fwidth(lattice.x),fwidth(lattice.y))));
      vec3 alloy=mix(vec3(0.139,0.153,0.165),vec3(0.093,0.114,0.133),raceWear);
      alloy+=raceTone*vec3(0.042,0.015,-0.012);
      alloy*=0.83+0.30*raceSteel.r;
      alloy+=vec3(0.029)*tread*(1.0-0.63*raceWear)+vec3(0.056)*raceStroke(abs(raceJoint-0.062),0.013);
      alloy*=1.0-0.77*jointShade;
      alloy=mix(alloy,vec3(0.026,0.037,0.046),raceStroke(raceX,0.37));
      alloy+=vec3(0.23,0.24,0.24)*raceStroke(min(raceS,raceLoop-raceS),0.36)*step(0.45,fract(raceDeck.x*1.87));
      alloy+=vec3(0.084,0.092,0.097)*raceStroke(abs(raceX-2.61),0.036)*step(0.44,fract(raceS/raceSection*0.50));
      diffuseColor.rgb*=alloy;
    `).replace("#include <roughnessmap_fragment>", /* glsl */`
      float roughnessFactor=mix(mix(0.51+0.10*raceSteel.g,0.205+0.044*raceSteel.g,raceWear),
                                0.79+0.08*raceSteel.g,matte);
    `).replace("#include <metalnessmap_fragment>", /* glsl */`
      float metalnessFactor=clamp(mix(mix(0.61,0.91,raceWear),0.34,matte)+(raceSteel.b-0.62)*0.19,0.05,0.96);
    `).replace("#include <normal_fragment_maps>",
      THREE.ShaderChunk.normal_fragment_maps.replace("mapN.xy *= normalScale;",
        "mapN.xy *= normalScale * mix(1.0,0.37,raceWear);"))
    .replace("#include <emissivemap_fragment>", /* glsl */`
      #include <emissivemap_fragment>
      float guideLine=raceStroke(abs(raceX-0.206),0.028)*(1.0-0.85*jointShade);
      float shoulder=raceStroke(abs(raceX-7.48),0.031)*step(0.25,fract(raceS/raceSection));
      float grazing=1.0-saturate(dot(normal,normalize(vViewPosition)));
      float bleed=exp(-max(0.0,raceX-0.29)*5.1)*(0.19+0.81*grazing*grazing)*(1.0-guideLine);
      totalEmissiveRadiance+=vec3(0.075,0.236,0.389)*(guideLine*(0.81+0.40*racePulse)+bleed*0.41);
      totalEmissiveRadiance+=vec3(0.27,0.138,0.049)*shoulder;
      // Analytic reflection of the gate lamp row. No second camera pass;
      // point lamps still contribute normal PBR highlights in the main pass.
      if(raceGrade>0.5 && raceWear>0.08 && min(raceS,raceLoop-raceS)<34.0) {
        vec3 reflected=transpose(mat3(viewMatrix))*reflect(-normalize(vViewPosition),normal);
        float align=dot(reflected,raceGateT);
        if(abs(align)>0.07){
          float hit=dot(raceGateP-raceWorld,raceGateT)/align;
          if(hit>0.25 && hit<32.0){
            vec3 relative=raceWorld+reflected*hit-raceGateP;
            float height=dot(relative,raceGateU), lateral=dot(relative,raceGateR);
            float bar=1.0-smoothstep(0.15,0.47,abs(height-5.19));
            float lamp=1.0-smoothstep(0.14,0.36,abs(fract(lateral/0.83+0.5)-0.5));
            float clip=1.0-smoothstep(4.94,5.41,abs(lateral));
            totalEmissiveRadiance+=vec3(0.44,0.29,0.15)*clip*bar*(0.22+0.78*lamp)
              *raceWear*(0.38+0.62*grazing)*(0.64+0.36*raceGateSignal)*(1.0-smoothstep(7.0,32.0,hit));
          }
        }
      }
    `);
  };
  material.customProgramCacheKey=()=> "lunar-cinematic-track-pbr-v1";
  return { material,pulse,gateSignal,textures:[orm,normal],setTier(tier) {
    grade.value=tier==="low"?0:tier==="balanced"?1:2;
    material.normalScale.setScalar(tier==="low"?0.29:tier==="balanced"?0.47:0.60);
  }};
}
