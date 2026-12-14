// WebGL renderer from the supplied Toolcraft Studio Flux export, without text or demo playback.
const startFlux=(()=>{
function e(e){let t=e.getContext(`webgl2`,{antialias:!1,depth:!1,preserveDrawingBuffer:!0,premultipliedAlpha:!0});if(!t?.getExtension(`EXT_color_buffer_float`))throw Error(`Flux benötigt WebGL 2 mit Gleitkomma-Texturen.`);let n=t,r=[],i=[],a=n.getParameter(n.MAX_TEXTURE_SIZE);function o(e,t){let r=n.createShader(e);return n.shaderSource(r,t),n.compileShader(r),r}let s=o(n.VERTEX_SHADER,`#version 300 es
out vec2 uv;
void main(){
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv*2.-1.,0.,1.);
}`);function c(e){let t=o(n.FRAGMENT_SHADER,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 frag;
uniform vec2 metric, cell, start, endPoint, stroke;
uniform float dt, radius;
vec2 brushDelta(){
  vec2 segment = (endPoint-start)*metric;
  vec2 point = (uv-start)*metric;
  float along = clamp(dot(point,segment)/max(dot(segment,segment),1e-8),0.,1.);
  return (point-segment*along)/radius;
}
vec2 pigmentCoords(vec2 q,float phase,float drift,out vec2 motion){
  motion = vec2(sin(q.y*7.+phase+sin(q.x*6.-phase)),
                cos(q.x*8.-phase+sin(q.y*8.+phase)));
  // Taper displacement at the edge instead of stretching the border texels.
  return uv + motion*(drift*.026)/metric * smoothstep(vec2(0.),vec2(.052),min(uv,1.-uv));
}
`+e),r=n.createProgram();if(n.attachShader(r,s),n.attachShader(r,t),n.linkProgram(r),!n.getProgramParameter(r,n.LINK_STATUS))throw Error([n.getShaderInfoLog(s),n.getShaderInfoLog(t),n.getProgramInfoLog(r)].join(` `));n.deleteShader(t);let a={};for(let e=0;e<n.getProgramParameter(r,n.ACTIVE_UNIFORMS);e++){let{name:t}=n.getActiveUniform(r,e);a[t]=n.getUniformLocation(r,t)}let c={program:r,uniforms:a};return i.push(c),c}function l(e=!1){let t=n.createTexture();n.bindTexture(n.TEXTURE_2D,t),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MIN_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MAG_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_S,n.CLAMP_TO_EDGE),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_T,n.CLAMP_TO_EDGE);let i=n.createFramebuffer();n.bindFramebuffer(n.FRAMEBUFFER,i),n.framebufferTexture2D(n.FRAMEBUFFER,n.COLOR_ATTACHMENT0,n.TEXTURE_2D,t,0);let a={buffer:i,texture:t,floating:e,width:0,height:0};return r.push(a),a}function u(e,t,r){return e.width===t&&e.height===r?!1:(e.width=t,e.height=r,n.bindTexture(n.TEXTURE_2D,e.texture),n.texImage2D(n.TEXTURE_2D,0,e.floating?n.RGBA16F:n.RGBA8,t,r,0,n.RGBA,e.floating?n.HALF_FLOAT:n.UNSIGNED_BYTE,null),!0)}function d(e,t,r={},i={}){n.bindFramebuffer(n.FRAMEBUFFER,t?.buffer??null),t?n.viewport(0,0,t.width,t.height):n.viewport(0,0,n.drawingBufferWidth,n.drawingBufferHeight),n.useProgram(e.program);let a=0;for(let t in r)n.activeTexture(n.TEXTURE0+a),n.bindTexture(n.TEXTURE_2D,r[t].texture),n.uniform1i(e.uniforms[t],a++);for(let t in i){let r=i[t],a=e.uniforms[t];a&&(typeof r==`boolean`?n.uniform1i(a,+r):typeof r==`number`?n.uniform1f(a,r):r.length===2?n.uniform2fv(a,r):n.uniform3fv(a,r))}n.drawArrays(n.TRIANGLES,0,3)}function f(e){n.bindFramebuffer(n.FRAMEBUFFER,e.buffer),n.clear(n.COLOR_BUFFER_BIT)}function p(){for(let{texture:e,buffer:t}of r)n.deleteTexture(e),n.deleteFramebuffer(t);i.forEach(({program:e})=>n.deleteProgram(e)),n.deleteShader(s)}return{gl:n,pass:c,surface:l,resize:u,run:d,clear:f,dispose:p,maxSize:a}}var t=[-5,-5],n=Math.PI*2;function r(e){return e*e*e*(10+e*(6*e-15))}function i(e){let t=parseInt(String(e).slice(1),16);return[(t>>16)/255,(t>>8&255)/255,(t&255)/255]}function a(a){let{gl:o,pass:s,surface:c,resize:l,run:u,clear:d,dispose:f,maxSize:p}=e(a),m=s(`// Cache a height map and three dye concentrations. The palette stays editable.
const mat2 spin = mat2(.8, .6, -.6, .8);
vec2 fold(vec2 q, float scale, float strength) {
  vec2 p = q * scale;
  p.x += strength * (sin(p.y + 1.7) + .43 * cos(1.63*p.y));
  p.y += strength * sin(p.x - 1.1);
  p.x -= strength * sin(p.y - .85);
  return p/scale;
}
void main() {
  vec2 q = (uv - .5) * metric;
  vec2 p = q;
  float k = 11.;
  float marble = 0.;
  float weight = .55;
  for (int i = 0; i < 9; i++) {
    p = spin * fold(p, k, i == 0 ? .51 : .77);
    marble += weight * sin(k*p.y + .68*cos(p.x*k));
    weight *= .76;
    k *= 1.86;
  }
  // Bring the large-scale folds back into the original coordinate system.
  for (int i = 0; i < 9; i++) p = p * spin;
  vec2 st = p / metric + .5;
  float x = st.x, y = st.y - .5;
  float l = x - .118 - .56*y*y - .09*y;
  float r = x - .682 - .48*y + .38*y*y;
  float b = x - .817 - .52*y + .34*y*y;
  float cyan = max(exp(-53.*l*l), .81 * smoothstep(.3,.56,x-y-.79));
  float pink = exp(-53.*r*r);
  float purple = max(exp(-115.*b*b), exp(-55.*(l-.105)*(l-.105))*.55);
  vec3 zones = vec3(cyan, purple, pink);
  float height = .51 + .49*marble + .065*sin(117.*p.y+marble*3.)
                    + .08*cos(53.*p.x - 18.*p.y);
  float vein = pow(max(.0, 1.-abs(marble-.13)*5.), 3.);
  float light = clamp(.06 + .91*height + .34*vein, .06, 1.18);
  float glint = smoothstep(.7,1.08,height + .18*vein);
  frag = vec4(zones * light, glint);
}\r
`),h=s(`uniform sampler2D pigment, previous, velocity, base;
uniform vec3 cold, middle, hot;
uniform float phase, drift, restore, strength, curl, diffusion, deposit;

void main() {
  vec4 source = texture(base,uv);
  vec2 q = (uv-.5)*metric;
  vec2 motion;
  vec2 st = pigmentCoords(q,phase,drift,motion);
  vec2 v = texture(velocity,uv).xy;
  vec2 back = uv - dt * texture(velocity,uv-.5*dt*v/metric).xy/metric;
  vec4 dye = texture(previous,back);
  vec2 d = brushDelta();
  float radial = dot(d,d);
  float speed = min(1., length(stroke)*4. + .085) * strength;
  float brush = exp(-radial*1.85)*speed;
  // Spread pigment only in the wake. Stationary letters stay sharp.
  float agitation = smoothstep(.003,.35,length(v)+brush);
  if (diffusion > 0. && agitation > .001) {
    vec2 stepUV = (.0038*diffusion*sqrt(dt*60.))/metric;
    vec2 dx=vec2(stepUV.x,0.), dy=vec2(0.,stepUV.y);
    vec4 neighbors = texture(previous,back+dx)+texture(previous,back-dx)
                   + texture(previous,back+dy)+texture(previous,back-dy);
    dye = mix(dye,neighbors*.25,.65*diffusion*agitation);
  }
  // Feed ribbons of fresh pigment along the swept segment, including sub-frame strokes.
  vec4 fiber = texture(pigment,1.-abs(mod(st*1.36 + .2*motion,2.)-1.));
  float t = .5+.5*sin(q.x*6.6 - q.y*5.2 + 1.4*phase + fiber.a*1.2 + dot(fiber.rgb,vec3(2.)));
  vec3 hue = mix(mix(cold,middle,smoothstep(.04,.62,t)),hot,smoothstep(.4,.96,t));
  float shine = dot(fiber.rgb,vec3(.55))+.35*fiber.a;
  vec3 paint = hue*(.9+.5*shine) + vec3(.65,.44,.55)*shine;
  float inject = 1.-exp(-deposit*brush*dt*(7.+curl*13.)*(.4+shine));
  dye = mix(dye,vec4(min(paint,vec3(1)),1.),inject);
  float blend = 1.-exp(-dt*restore/(1.+8.*length(v)+brush*20.));
  frag = mix(dye,source,blend);
}\r
\r
`),g=s(`
uniform sampler2D image, base;
uniform float recoveryMix;
void main(){frag=mix(texture(image,uv),texture(base,uv),recoveryMix);}
`),_=s(`
uniform sampler2D field;
uniform float curl, strength, clock, drag;
void main(){
  vec3 here = texture(field,uv).xyz;
  vec2 v = texture(field,uv-here.xy*dt/metric).xy*exp(-dt*drag);
  vec2 X=vec2(cell.x,0), Y=vec2(0,cell.y);
  vec2 grad = vec2(abs(texture(field,uv+X).z)-abs(texture(field,uv-X).z),
                   abs(texture(field,uv+Y).z)-abs(texture(field,uv-Y).z));
  v += dt*curl*32.*here.z*vec2(grad.y,-grad.x)/(length(grad)+.0001);
  vec2 d = brushDelta();
  float r2 = dot(d,d);
  float f = exp(-r2*1.5);
  float speed = min(length(stroke),2.5);
  vec2 spin = vec2(-d.y,d.x);
  vec2 q = uv * metric;
  float noise = sin(q.x*83.+clock)*cos(q.y*81.-clock)
              + .62*sin(q.x*165.-clock)*cos(q.y*196.+clock);
  vec2 push = stroke*1.03 + spin*curl*(.26+speed*(.32+noise*1.65));
  v = mix(v,push*strength,1.-exp(-dt*24.*f));
  frag=vec4(v,0.,1.);
}`),v=s(`
uniform sampler2D field;
void main(){
  vec2 X=vec2(cell.x,0), Y=vec2(0,cell.y);
  vec2 l=texture(field,uv-X).xy, r=texture(field,uv+X).xy;
  vec2 b=texture(field,uv-Y).xy, t=texture(field,uv+Y).xy;
  frag=vec4(.5*(r.x-l.x+t.y-b.y),.5*(r.y-l.y-t.x+b.x),0.,1.);
}`),y=s(`
uniform sampler2D field, rhs;
uniform float coefficient;
void main() {
  vec2 x = vec2(cell.x,0), y = vec2(0,cell.y);
  vec2 sum = texture(field,uv+x).xy + texture(field,uv-x).xy
           + texture(field,uv+y).xy + texture(field,uv-y).xy;
  frag = vec4((texture(rhs,uv).xy + coefficient*sum)/(1.+4.*coefficient),0.,1.);
}`),b=c(!0),x=s(`
uniform sampler2D field, div;
void main(){
  vec2 X=vec2(cell.x,0), Y=vec2(0,cell.y);
  float sum = texture(field,uv-X).x+texture(field,uv+X).x
            + texture(field,uv-Y).x+texture(field,uv+Y).x;
  frag=vec4((sum-texture(div,uv).r)*.25,0.,0.,1.);
}`),S=s(`
uniform sampler2D field, flow, div;
void main(){
  vec2 X=vec2(cell.x,0), Y=vec2(0,cell.y);
  vec2 gradient = vec2(texture(field,uv+X).x-texture(field,uv-X).x,
                       texture(field,uv+Y).x-texture(field,uv-Y).x);
  vec2 v = texture(flow,uv).xy-.5*gradient;
  v *= smoothstep(vec2(0),cell*2.,min(uv,1.-uv));
  frag=vec4(v/(max(1.,length(v)*.36)),texture(div,uv).g,1.);
}`),C=s(`uniform sampler2D pigment, lettering;
uniform vec3 cold, middle, hot, paper;
uniform float phase, drift, brightness;

vec4 marble(vec2 st) {
  vec4 c = texture(pigment, st);
  vec3 rgb = cold*c.r + middle*c.g + hot*c.b;
  float value = max(c.r,max(c.g,c.b));
  rgb += vec3(.52,.46,.54)*c.a*value;
  return clamp(vec4(rgb, value*1.6)*brightness,0.,1.);
}

void main() {
  vec2 motion;
  vec2 st = pigmentCoords((uv-.5)*metric,phase,drift,motion);
  vec4 source = marble(st);
  float mask = texture(lettering, uv).a;
  vec3 sheen = mix(cold,hot,.5+.48*sin(6.*uv.x+2.1*uv.y+phase));
  vec3 ink = paper * (.92 + .08*sheen) + .08*source.rgb;
  source = mix(source,vec4(min(ink,vec3(1)),1.),mask);
  frag = source;
}\r
`),w=c(),ee=c(),T=c(),E=c(!0),D=c(!0),O=c(!0),k=c(!0),A=c(!0),j=c(!0),M=c(!0),N=document.createElement(`canvas`),P=N.getContext(`2d`),F=``,I=!1,L=!0,R=1,z=null,B=null,V=-1,H=!1,te=0,ne=0,re=!1;function U(e){u(g,e,{image:R===1?T:j,base:T},{recoveryMix:r(R)})}function ie(e,t,n){let r=String(n[`type.word`]??``).trim(),i=Number(n[`type.weight`]),a=Number(n[`type.size`]),s=JSON.stringify([e,t,r,i,a]);if(s!==F){if(F=s,N.width!==e&&(N.width=e),N.height!==t&&(N.height=t),P.clearRect(0,0,e,t),r){P.font=i+` 180px "Inter Variable", sans-serif`,P.fillStyle=`#fff`;let n=P.measureText(r),o=n.actualBoundingBoxLeft+n.actualBoundingBoxRight,s=n.actualBoundingBoxAscent+n.actualBoundingBoxDescent,c=Math.min(e*a/100/Math.max(o,1),t*.77/Math.max(s,1));P.save(),P.translate(e/2,t/2),P.scale(c,c),P.fillText(r,(n.actualBoundingBoxLeft-n.actualBoundingBoxRight)/2,(n.actualBoundingBoxAscent-n.actualBoundingBoxDescent)/2),P.restore()}o.bindTexture(o.TEXTURE_2D,ee.texture),o.pixelStorei(o.UNPACK_FLIP_Y_WEBGL,!0),o.texImage2D(o.TEXTURE_2D,0,o.RGBA,o.RGBA,o.UNSIGNED_BYTE,N),o.pixelStorei(o.UNPACK_FLIP_Y_WEBGL,!1),L=!0}}function W(e,o,s,c,f){let g=Math.min(.045,Math.max(.004,(f-te)/1e3));te=f;let N=!!s[`flow.hold`],P=Math.min(1,p/Math.max(e,o),Math.sqrt(1e7/(e*o)));e=Math.max(1,Math.round(e*P)),o=Math.max(1,Math.round(o*P));let F=a.width!==e||a.height!==o;if(F&&(a.width=e,a.height=o),N&&I&&!L){(!H||F)&&U(null),H=!0;return}H=!1,ne=c;let W=Math.min(e,o),G=[e/W,o/W],K=Math.min(228,490/Math.max(...G)),ae=Math.max(1,Math.round(K*G[0])),oe=Math.max(1,Math.round(K*G[1]));if(l(w,e,o)){u(m,w,{},{metric:G}),l(T,e,o),l(j,e,o),l(M,e,o);for(let e of[E,D,b,O,k,A])l(e,ae,oe);L=!0}ie(e,o,s),L&&(d(E),d(k),z=null,R=1);let q=B,J=V>=0;if(J){let e=V*n;q=[.5-.375*Math.cos(e),.5+.18*Math.sin(e)-.024*Math.cos(2*e)],V+=g/2.1,V>=1&&(V=-1)}J!==re&&(z=null),re=J;let Y=z??q??t,X=q??t,Z=Number(s[`flow.strength`])/100*(J?.83:1),se=Number(s[`flow.curl`])/100,ce=Number(s[`flow.radius`])/100*(J?.75:1),Q=Math.max(1,Number(s[`flow.recovery`]??4)),$=R===1;q&&Z>0&&!L?(!$&&R>0&&(U(M),[j,M]=[M,j]),R=0):$||(R=Math.min(1,R+g/Q),R===1&&(d(E),d(k)));let le={metric:G,phase:c,drift:Number(s[`ink.drift`])/100,cold:i(s[`ink.left`]),middle:i(s[`ink.middle`]),hot:i(s[`ink.right`])};u(C,T,{pigment:w,lettering:ee},{...le,brightness:Number(s[`ink.density`])/100,paper:i(s[`type.tint`])});let ue=(X[0]-Y[0])*G[0],de=(X[1]-Y[1])*G[1],fe=Math.min(1/g,3.2/Math.max(1e-4,Math.hypot(ue,de))),pe={metric:G,dt:g,start:q?Y:t,endPoint:X,radius:ce,strength:Z,curl:se,stroke:q?[ue*fe,de*fe]:[0,0]};if(R<1){let e=[1/ae,1/oe],t=(Number(s[`liquid.viscosity`]??18)/100)**2,n=.48+7*(1-Number(s[`liquid.inertia`]??50)/100)**2+3.7*t+18*R**2/Q;u(_,D,{field:E},{...pe,cell:e,clock:f*.004,drag:n,strength:Z/(1+1.65*t)});let i=D;if(t>0){let n={cell:e,coefficient:g*K**2*.0016*t};u(y,E,{field:D,rhs:D},n),u(y,b,{field:E,rhs:D},n),i=b}u(v,O,{field:i},{cell:e});for(let t=0;t<5;t++)u(x,A,{field:k,div:O},{cell:e}),u(x,k,{field:A,div:O},{cell:e});u(S,E,{field:k,flow:i,div:O},{cell:e}),u(h,M,{pigment:w,base:T,previous:$?T:j,velocity:E},{...pe,...le,restore:(4.8-3.6*r(Math.min(1,3*R)))/Q,diffusion:Number(s[`liquid.diffusion`]??8)/100,deposit:Number(s[`liquid.deposit`]??100)/100}),[j,M]=[M,j]}z=q,U(null),I=!0,L=!1}return{render:W,dispose:f,invalidateFont(){F=``},point(e){B=e,e||(z=null)},action(e){L=!0,B=null,V=e===`demo`?0:-1},exportFrame(e,t,n,r){if(I&&(R<1||H))return{canvas:a,restore:()=>{}};let i={width:a.width,height:a.height,phase:ne};return W(n,r,e,t,performance.now()),{canvas:a,restore:()=>W(i.width,i.height,e,i.phase,performance.now())}}}}
const values={
  "type.word": "",
  "type.size": 94,
  "type.weight": 803,
  "type.tint": "#FFF4FB",
  "ink.left": "#853EF6",
  "ink.middle": "#0F81F0",
  "ink.right": "#08C3E1",
  "ink.density": 62,
  "ink.drift": 89,
  "liquid.viscosity": 36,
  "liquid.inertia": 63,
  "liquid.diffusion": 43,
  "liquid.deposit": 29,
  "flow.radius": 14,
  "flow.strength": 92,
  "flow.curl": 59,
  "flow.recovery": 8
};
const duration=12;

  return function startFlux(){
    const canvas=document.createElement('canvas');
    canvas.className='flux-canvas';
    canvas.setAttribute('aria-hidden','true');
    let renderer;
    try{renderer=a(canvas);}catch{
      document.body.classList.add('flux-still');
      return ()=>document.body.classList.remove('flux-still');
    }

    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='flux-toggle';
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const events=new AbortController(),{signal}=events;
    let paused=motion.matches,frame=0,last=0,elapsed=0,width,height;
    function draw(now){
      frame=0;
      if(document.hidden)return;
      if(last&&!paused)elapsed+=Math.min(80,now-last);
      last=now;
      renderer.render(width,height,values,elapsed/(duration*1000)*Math.PI*2,now);
      if(!paused&&(!window.flowDesktop||document.hasFocus()))frame=requestAnimationFrame(draw);
    }
    function refresh(){
      cancelAnimationFrame(frame);
      renderer.point(null);
      last=0;
      toggle.title=paused?'Animation abspielen':'Animation pausieren';
      toggle.setAttribute('aria-label',toggle.title);
      toggle.classList.toggle('paused',paused);
      if(!document.hidden)frame=requestAnimationFrame(draw);
    }
    function resize(){
      const scale=Math.min(2,devicePixelRatio,1920/Math.max(1,innerWidth,innerHeight));
      width=Math.max(1,Math.round(innerWidth*scale));
      height=Math.max(1,Math.round(innerHeight*scale));
      refresh();
    }
    const point=event=>{
      if(!paused&&event.isPrimary)renderer.point([event.clientX/innerWidth,1-event.clientY/innerHeight]);
    };
    const clear=()=>renderer.point(null);
    function stop(){
      document.body.classList.remove('flux-still');
      if(signal.aborted)return;
      events.abort();
      cancelAnimationFrame(frame);
      renderer.dispose();
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
      toggle.remove();
    }
    canvas.addEventListener('webglcontextlost',()=>{
      stop();
      document.body.classList.add('flux-still');
    },{signal});
    canvas.addEventListener('pointermove',point,{signal});
    canvas.addEventListener('pointerdown',point,{signal});
    canvas.addEventListener('pointerleave',clear,{signal});
    canvas.addEventListener('pointercancel',clear,{signal});
    canvas.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')clear();},{signal});
    window.addEventListener('blur',clear,{signal});
    if(window.flowDesktop)window.addEventListener('focus',refresh,{signal});
    window.addEventListener('resize',resize,{signal});
    document.addEventListener('visibilitychange',refresh,{signal});
    motion.addEventListener('change',()=>{paused=motion.matches;refresh();},{signal});
    toggle.addEventListener('click',()=>{paused=!paused;refresh();},{signal});
    document.body.prepend(canvas);
    document.body.append(toggle);
    resize();
    return stop;
  };
})();
