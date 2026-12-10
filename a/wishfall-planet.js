/* keepCanvas: the canvas is used again later, so its graphics context is kept (a released one cannot come back).
   Wishfall planet viewer: a lit sphere with a real surface map, optional rings.
   create({canvas, tex, ring, ringAlpha, atmo, interactive, keepCanvas}) -> {set({L,pa,b}), start(), dispose()} */
(function(){
function create(o){
 var THREE=window.THREE,canvas=o.canvas,renderer;
 try{renderer=new THREE.WebGLRenderer({canvas:canvas,alpha:true,antialias:true,premultipliedAlpha:true});}catch(e){return null;}
 var W=canvas.clientWidth||300,H=canvas.clientHeight||300;
 renderer.setPixelRatio(Math.min(3,Math.max(2,window.devicePixelRatio||1)));renderer.setSize(W,H,false);renderer.setClearColor(0x000000,0);
 var ext=o.ring?2.55:1.28;
 var scene=new THREE.Scene(),cam=new THREE.OrthographicCamera(-ext,ext,ext,-ext,0.1,20);cam.position.set(0,0,6);cam.lookAt(0,0,0);
 var ld=new THREE.TextureLoader();
 var tex=ld.load(o.tex,function(){draw();});tex.wrapS=THREE.RepeatWrapping;tex.anisotropy=4;
 var uni={uTex:{value:tex},uL:{value:new THREE.Vector3(0,0,1)},uAtmo:{value:o.atmo==null?0.25:o.atmo}};
 var mat=new THREE.ShaderMaterial({uniforms:uni,
  vertexShader:'varying vec2 vUv;varying vec3 vN;void main(){vUv=uv;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'uniform sampler2D uTex;uniform vec3 uL;uniform float uAtmo;varying vec2 vUv;varying vec3 vN;'+
  'void main(){vec3 n=normalize(vN);vec3 c=texture2D(uTex,vUv).rgb;float lam=dot(n,normalize(uL));float day=smoothstep(-0.06,0.16,lam);float sh=max(lam,0.0);'+
  'float limb=0.5+0.5*max(n.z,0.0);vec3 col=c*(0.035+1.1*pow(sh,0.8))*limb;col=mix(c*0.03,col,day);'+
  'float rim=pow(1.-max(n.z,0.0),3.0)*uAtmo*day;col+=vec3(.55,.65,.9)*rim*0.5;gl_FragColor=vec4(col,1.);}'});
 var user=new THREE.Group(),roll=new THREE.Group(),tilt=new THREE.Group(),spin=new THREE.Group();scene.add(user);user.add(roll);roll.add(tilt);tilt.add(spin);
 var sph=new THREE.Mesh(new THREE.SphereGeometry(1,96,64),mat);spin.add(sph);
 var ringMesh=null;
 if(o.ring){var rc=ld.load(o.ring,function(){draw();}),ra=ld.load(o.ringAlpha,function(){draw();});
  var rm=new THREE.ShaderMaterial({transparent:true,side:THREE.DoubleSide,depthWrite:false,uniforms:{uC:{value:rc},uA:{value:ra},uL:uni.uL,uIn:{value:1.24},uOut:{value:2.27}},
   vertexShader:'varying vec3 vP;varying vec3 vW;void main(){vP=position;vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:'uniform sampler2D uC;uniform sampler2D uA;uniform vec3 uL;uniform float uIn;uniform float uOut;varying vec3 vP;varying vec3 vW;'+
   'void main(){float r=length(vP.xy);float u=(r-uIn)/(uOut-uIn);if(u<0.||u>1.)discard;vec3 c=texture2D(uC,vec2(u,.5)).rgb;float a=texture2D(uA,vec2(u,.5)).r;'+
   '/* planet shadow on the rings: ray from the point toward the Sun hits the sphere? */ vec3 L=normalize(uL);float b=dot(vW,L);float disc=b*b-(dot(vW,vW)-1.);float sh=1.;if(disc>0.&&b<0.){sh=0.28;}'+
   'gl_FragColor=vec4(c*1.05*sh,a*0.96);}'});
  ringMesh=new THREE.Mesh(new THREE.PlaneGeometry(2*2.27,2*2.27,1,1),rm);ringMesh.rotation.x=-Math.PI/2;ringMesh.renderOrder=2;tilt.add(ringMesh);}
 var running=false,t0=performance.now(),spinRate=o.spin||0.06;
 function draw(){renderer.render(scene,cam);}
 /* turn it with a finger (o.interactive): drag to rotate, pinch to zoom, double tap to reset.
    The Sun stays where it really is, so the lit side never changes; you turn the globe under its light.
    A few seconds after you let go it eases back to the true view. */
 var Q=new THREE.Quaternion(),qa=new THREE.Quaternion(),ax=new THREE.Vector3(),zoom=1,lastT=0,ptrs={},pinch0=0,zoom0=1,lastTap=0,idleAt=0,hint=null,touched=false;
 function rot(dx,dy){var k=Math.PI/(canvas.clientWidth||300)*1.15/zoom;ax.set(0,1,0);qa.setFromAxisAngle(ax,dx*k);Q.premultiply(qa);ax.set(1,0,0);qa.setFromAxisAngle(ax,dy*k);Q.premultiply(qa);user.quaternion.copy(Q);idleAt=performance.now();}
 function setZoom(z){zoom=Math.max(1,Math.min(3,z));cam.zoom=zoom;cam.updateProjectionMatrix();idleAt=performance.now();}
 function firstTouch(){if(touched)return;touched=true;if(hint){hint.style.opacity='0';}}
 var LS=[];function on(t,f,op){canvas.addEventListener(t,f,op);LS.push([t,f,op]);}
 if(o.interactive){
  canvas.style.touchAction='none';
  on('pointerdown',function(e){firstTouch();ptrs[e.pointerId]={x:e.clientX,y:e.clientY};try{canvas.setPointerCapture(e.pointerId);}catch(er){}var ids=Object.keys(ptrs);
   if(ids.length===2){var a=ptrs[ids[0]],b=ptrs[ids[1]];pinch0=Math.hypot(a.x-b.x,a.y-b.y)||1;zoom0=zoom;}
   var now=performance.now();if(ids.length===1&&now-lastTap<300){Q.identity();user.quaternion.identity();setZoom(1);}lastTap=now;idleAt=now;});
  on('pointermove',function(e){var p=ptrs[e.pointerId];if(!p)return;var ids=Object.keys(ptrs);
   if(ids.length>=2){p.x=e.clientX;p.y=e.clientY;var a=ptrs[ids[0]],b=ptrs[ids[1]];var d=Math.hypot(a.x-b.x,a.y-b.y)||1;setZoom(zoom0*d/pinch0);return;}
   rot(e.clientX-p.x,e.clientY-p.y);p.x=e.clientX;p.y=e.clientY;});
  var up=function(e){delete ptrs[e.pointerId];idleAt=performance.now();};
  on('pointerup',up);on('pointercancel',up);on('lostpointercapture',up);
  on('wheel',function(e){e.preventDefault();firstTouch();setZoom(zoom*(e.deltaY<0?1.12:1/1.12));},{passive:false});
  try{var par=canvas.parentNode;if(par&&o.hint!==false){hint=document.createElement('div');hint.textContent='Drag to turn it · pinch to zoom';
   hint.style.cssText='position:absolute;left:'+canvas.offsetLeft+'px;width:'+(canvas.clientWidth||342)+'px;top:'+(canvas.offsetTop+2)+'px;text-align:center;font:500 11px Outfit,sans-serif;letter-spacing:.06em;color:rgba(214,226,255,.62);pointer-events:none;opacity:0;transition:opacity .6s ease';
   par.appendChild(hint);setTimeout(function(){if(hint&&!touched)hint.style.opacity='1';},900);setTimeout(function(){if(hint)hint.style.opacity='0';},6000);}}catch(er){}
 }
 function settle(now){if(!o.interactive||Object.keys(ptrs).length||now-idleAt<3500)return;var moved=false;
  if(Math.abs(Q.w)<0.99999){qa.identity();Q.slerp(qa,0.06);user.quaternion.copy(Q);moved=true;}else if(!(Q.x===0&&Q.y===0&&Q.z===0)){Q.identity();user.quaternion.identity();}
  if(zoom>1.001){zoom=1+(zoom-1)*0.92;if(zoom<1.002)zoom=1;cam.zoom=zoom;cam.updateProjectionMatrix();moved=true;}}
 function frame(now){if(!running)return;if(!canvas.isConnected){running=false;return;}requestAnimationFrame(frame);spin.rotation.y=((now-t0)/1000)*spinRate;settle(now);draw();}
 return {
  set:function(p){if(p.L)uni.uL.value.set(p.L[0],p.L[1],p.L[2]);if(p.pa!=null)roll.rotation.z=p.pa;if(p.b!=null)tilt.rotation.x=p.b;draw();},
  start:function(){if(running)return;running=true;requestAnimationFrame(frame);},
  stop:function(){running=false;},
  dispose:function(){running=false;LS.forEach(function(l){canvas.removeEventListener(l[0],l[1],l[2]);});LS.length=0;try{if(hint&&hint.parentNode)hint.parentNode.removeChild(hint);}catch(e){}try{renderer.dispose();if(!o.keepCanvas)renderer.forceContextLoss();}catch(e){}}
 };
}
window.WishfallPlanet={create:create};
})();
