import * as THREE from './vendor/three/three.module.js';
import { exportPage, makeSvg } from './export.mjs';
import { panelAt, visibleAt } from './assembly-motion.mjs';

const vertexShader = /* glsl */ String.raw
`
attribute vec3 film;
attribute float printable;
attribute float opacityOfFilm;
varying vec3 vFilm;
varying float vPrintable;
varying float vOpacity;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vFilm=film;
  vPrintable=printable;
  vOpacity=opacityOfFilm;
  vUv=uv;
  vNormal=normalize(normalMatrix*normal);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}
`;
const fragmentShader = /* glsl */ String.raw
`
uniform sampler2D ink;
uniform float hasArtwork;
varying vec3 vFilm;
varying float vPrintable;
varying float vOpacity;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vec4 art=texture2D(ink,vUv);
  float mask=gl_FrontFacing ? art.a*hasArtwork*vPrintable : 0.0;
  vec3 color=mix(vFilm,art.rgb,mask);
  vec3 facing=normalize(vNormal)*(gl_FrontFacing ? 1.0 : -1.0);
  float key=max(0.0,dot(facing,vec3(-0.36,0.66,0.66)));
  float fill=max(0.0,dot(facing,vec3(0.75,-0.30,0.59)));
  float light=0.74+0.24*key+0.04*fill;
  gl_FragColor=vec4(color*light,vOpacity);
  #include <colorspace_fragment>
}
`;

const alpha = tint => Number(tint?.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/)?.[1]??1);
function matrix(pose) {
  if (pose.affine) return new DOMMatrix(pose.affine);
  return new DOMMatrix().translateSelf(pose.x??0,pose.y??0,pose.z??0)
    .rotateAxisAngleSelf(1,0,0,pose.rx??0).rotateAxisAngleSelf(0,1,0,pose.ry??0).rotateAxisAngleSelf(0,0,1,pose.rz??0);
}

export function createMeshView(plane, model, onUnavailable) {
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{antialias:true,alpha:true});
  if (!context) { onUnavailable(); return null; }
  const renderer=new THREE.WebGLRenderer({canvas,context,antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
  renderer.domElement.className='assembly-mesh';
  renderer.domElement.style.display='block';
  renderer.domElement.style.position='absolute';
  renderer.domElement.style.inset='0';
  renderer.domElement.style.pointerEvents='none';
  renderer.domElement.setAttribute('aria-hidden','true');
  renderer.setClearColor(0,0);
  const scene=new THREE.Scene(), group=new THREE.Group(), camera=new THREE.PerspectiveCamera();
  group.matrixAutoUpdate=false;
  scene.add(group);

  const atlas=document.createElement('canvas'), ctx=atlas.getContext('2d',{alpha:true});
  atlas.width=atlas.height=1;
  let texture=new THREE.CanvasTexture(atlas);
  texture.colorSpace=THREE.SRGBColorSpace;
  const uniforms={ink:{value:texture},hasArtwork:{value:0}};
  const material={uniforms,vertexShader,fragmentShader,side:THREE.DoubleSide,toneMapped:false};
  const opaque=new THREE.ShaderMaterial(material);
  const glass=new THREE.ShaderMaterial({...material,transparent:true,depthWrite:false,forceSinglePass:true});

  const meshPanels=model.panels.filter(panel=>panel.vertices);
  meshPanels.sort((a,b)=>alpha(b.tint)-alpha(a.tint));
  const size=meshPanels.length*3;
  const positions=new Float32Array(size*3), normals=new Float32Array(size*3);
  const colors=new Float32Array(size*3), uv=new Float32Array(size*2);
  const printable=new Float32Array(size), opacityOfFilm=new Float32Array(size);
  const normalIds=new Map();
  const triangles=meshPanels.map((panel,i)=>{
    const p=panel.vertices;
    const source=[p[0],p[2],p[1]].map(([x,y,z=0],vertex)=>{
      const index=i*3+vertex;
      const paint=panel.tint??'#e5dac4';
      const base=paint.startsWith('rgba')?paint.replace(/^rgba\(([^,]+,[^,]+,[^,]+),[^)]+\)$/,'rgb($1)'):paint;
      colors.set(new THREE.Color(base).toArray(),index*3);
      printable[index]=Number(Boolean(panel.texture));
      opacityOfFilm[index]=alpha(paint);
      const u=(panel.texture?.left??0)+x,v=(panel.texture?.top??0)+y;
      const key=panel.texture ? (panel.surface??panel.id)+':'+u.toFixed(5)+':'+v.toFixed(5) : panel.id+':'+vertex;
      if (!normalIds.has(key)) normalIds.set(key,normalIds.size);
      return {x,y,z,u,v,index,normalId:normalIds.get(key)};
    });
    return {panel,source};
  });
  const normalSums=new Float32Array(3*normalIds.size);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('film',new THREE.BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  geometry.setAttribute('printable',new THREE.BufferAttribute(printable,1));
  geometry.setAttribute('opacityOfFilm',new THREE.BufferAttribute(opacityOfFilm,1));
  const solidCount=meshPanels.filter(p=>alpha(p.tint)===1).length*3;
  if (solidCount) geometry.addGroup(0,solidCount,0);
  if (solidCount<size) geometry.addGroup(solidCount,size-solidCount,1);
  const mesh=new THREE.Mesh(geometry,[opaque,glass]);
  mesh.frustumCulled=false;
  group.add(mesh);

  let width=0,height=0, frame=0, revision=0, disposed=false;
  const render=()=>{ if (width&&height&&!disposed) renderer.render(scene,camera); };
  const failed=event=>{event.preventDefault(); onUnavailable();};
  renderer.domElement.addEventListener('webglcontextlost',failed);
  plane.append(renderer.domElement);

  function draw(position) {
    const transforms=new Map();
    for (const panel of model.panels) {
      const local=matrix(panelAt(panel,position));
      transforms.set(panel.id,transforms.get(panel.parent)?.multiply(local)??local);
    }
    normalSums.fill(0);
    for (const {panel,source} of triangles) {
      const local=transforms.get(panel.id);
      const visible=visibleAt(panel,position);
      for (const {x,y,z,index} of source) {
        const at=visible?local.transformPoint(new DOMPoint(x,y,z)):{x:0,y:0,z:0};
        positions.set([at.x,-at.y,at.z],index*3);
      }
      const a=source[0].index*3,b=a+3,c=a+6;
      const ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2];
      const vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2];
      for(const {normalId} of source) {
        normalSums[normalId*3]+=uy*vz-uz*vy;
        normalSums[normalId*3+1]+=uz*vx-ux*vz;
        normalSums[normalId*3+2]+=ux*vy-uy*vx;
      }
    }
    for (const {source} of triangles) for (const {normalId,index} of source) {
      const n=normalId*3;
      const len=Math.hypot(normalSums[n],normalSums[n+1],normalSums[n+2])||1;
      normals.set([normalSums[n]/len,normalSums[n+1]/len,normalSums[n+2]/len],index*3);
    }
    geometry.attributes.position.needsUpdate=true;
    geometry.attributes.normal.needsUpdate=true;
    render();
  }

  function setCamera({width: w,height: h,perspective,scale,rotation,anchor}) {
    if (!w||!h) return;
    if (w!==width||h!==height) {
      width=w; height=h;
      renderer.setSize(width,height);
    }
    camera.fov=2*Math.atan(height/(2*perspective))*180/Math.PI;
    camera.aspect=width/height;
    camera.position.z=perspective/scale;
    camera.near=Math.max(.01,camera.position.z*.001);
    camera.far=Math.max(20000,camera.position.z*10);
    camera.updateProjectionMatrix();
    const transform=rotation.translate(-anchor[0],-anchor[1],-anchor[2]).toFloat64Array();
    const signs=[1,-1,1,1];
    group.matrix.fromArray(transform.map((value,i)=>value*signs[i%4]*signs[Math.floor(i/4)]));
    group.matrixWorldNeedsUpdate=true;
    render();
  }

  function setArtwork(design) {
    const version=++revision;
    cancelAnimationFrame(frame);
    if (!design.artwork?.length) { uniforms.hasArtwork.value=0; render(); return; }
    frame=requestAnimationFrame(async()=>{
      if (disposed||version!==revision) return;
      const only={...design,designLayer:true};
      const source=exportPage(only,[]);
      const picture=new Image();
      picture.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(makeSvg(only,[]));
      try { await picture.decode(); } catch { if (!disposed&&version===revision) onUnavailable(); return; }
      if (disposed||version!==revision) return;
      const extent=Math.min(2048,renderer.capabilities.maxTextureSize);
      const rasterWidth=Math.max(1,Math.ceil(extent*Math.min(1,source.width/source.height)));
      const rasterHeight=Math.max(1,Math.ceil(extent*Math.min(1,source.height/source.width)));
      if (atlas.width!==rasterWidth||atlas.height!==rasterHeight) {
        // WebGL allocates immutable texture storage on first upload.
        texture.dispose();
        atlas.width=rasterWidth;
        atlas.height=rasterHeight;
        texture=new THREE.CanvasTexture(atlas);
        texture.colorSpace=THREE.SRGBColorSpace;
        uniforms.ink.value=texture;
      } else {
        ctx.clearRect(0,0,atlas.width,atlas.height);
      }
      ctx.drawImage(picture,0,0,atlas.width,atlas.height);
      for (const {source:bounds} of triangles) for(const {u,v,index} of bounds) {
        uv.set([(u-source.x)/source.width,1-(v-source.y)/source.height],index*2);
      }
      geometry.attributes.uv.needsUpdate=true;
      texture.needsUpdate=true;
      uniforms.hasArtwork.value=1;
      render();
    });
  }

  return {draw,setCamera,setArtwork,dispose() {
    disposed=true;
    cancelAnimationFrame(frame);
    renderer.domElement.removeEventListener('webglcontextlost',failed);
    renderer.domElement.remove();
    texture.dispose(); geometry.dispose(); opaque.dispose(); glass.dispose(); renderer.dispose(); renderer.forceContextLoss();
  }};
}
