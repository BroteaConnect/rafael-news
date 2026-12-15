// The pulse: one cloud of points and one shader, on bare WebGL.
//
// No library on purpose. A scene graph would cost a few hundred kilobytes to
// draw a single `POINTS` call, and this portal answers for every byte it sends
// (scripts/gate-web.mjs). What is left when the library goes is small: a
// rotation matrix, a lens, two buffers.
//
// One shader carries the whole story. Every point has a random direction and a
// random vector (radius, band, longitude, size). The vertex shader builds two
// positions from them — a loose cloud, and a place on one of seven latitude
// bands that turn in alternate directions — and mixes the two by `uProg`:
// 1 is a calm market, settled into its bands; 0 is the cloud.

export type Rgb = [number, number, number];

export interface Core {
  /** 0 (agitated) … 1 (calm); eased toward on every frame */
  prog: number;
  /** send a shell of light out through the cloud */
  pulse(): void;
  /** pointer in clip space, and whether it is over the canvas */
  point(x: number, y: number, on: boolean): void;
  start(): void;
  stop(): void;
}

/** Camera distance and focal length of a 35° lens. */
const DISTANCE = 6.2;
const FOCAL = 1 / Math.tan((35 * Math.PI) / 360);
/** The dial the rings are drawn against (DeskPulse.astro), in CSS pixels. */
const DIAL = 476;

// Simplex noise by Ian McEwan and Stefan Gustavson (Ashima Arts), MIT licence:
// https://github.com/ashima/webgl-noise — and a curl of it, so the drift has no
// sources or sinks and the cloud never clumps.
const NOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
const vec2 C=vec2(1.0/6.0,1.0/3.0);
const vec4 D=vec4(0.0,0.5,1.0,2.0);
vec3 i=floor(v+dot(v,C.yyy));
vec3 x0=v-i+dot(i,C.xxx);
vec3 g=step(x0.yzx,x0.xyz);
vec3 l=1.0-g;
vec3 i1=min(g.xyz,l.zxy);
vec3 i2=max(g.xyz,l.zxy);
vec3 x1=x0-i1+C.xxx;
vec3 x2=x0-i2+C.yyy;
vec3 x3=x0-D.yyy;
i=mod289(i);
vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
float n_=0.142857142857;
vec3 ns=n_*D.wyz-D.xzx;
vec4 j=p-49.0*floor(p*ns.z*ns.z);
vec4 x_=floor(j*ns.z);
vec4 y_=floor(j-7.0*x_);
vec4 x=x_*ns.x+ns.yyyy;
vec4 y=y_*ns.x+ns.yyyy;
vec4 h=1.0-abs(x)-abs(y);
vec4 b0=vec4(x.xy,y.xy);
vec4 b1=vec4(x.zw,y.zw);
vec4 s0=floor(b0)*2.0+1.0;
vec4 s1=floor(b1)*2.0+1.0;
vec4 sh=-step(h,vec4(0.0));
vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
vec3 p0=vec3(a0.xy,h.x);
vec3 p1=vec3(a0.zw,h.y);
vec3 p2=vec3(a1.xy,h.z);
vec3 p3=vec3(a1.zw,h.w);
vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
m=m*m;
return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec3 snoise3(vec3 p){return vec3(snoise(p),snoise(p+vec3(31.4,17.2,7.7)),snoise(p+vec3(-11.3,43.1,23.9)));}
vec3 curl(vec3 p){
const float e=0.12;
vec3 dx=vec3(e,0.0,0.0),dy=vec3(0.0,e,0.0),dz=vec3(0.0,0.0,e);
vec3 px0=snoise3(p-dx),px1=snoise3(p+dx);
vec3 py0=snoise3(p-dy),py1=snoise3(p+dy);
vec3 pz0=snoise3(p-dz),pz1=snoise3(p+dz);
return vec3((py1.z-py0.z)-(pz1.y-pz0.y),(pz1.x-pz0.x)-(px1.z-px0.z),(px1.y-px0.y)-(py1.x-py0.x))/(2.0*e);
}`;

const VERT = `
attribute vec3 aDir;
attribute vec4 aRnd;
uniform float uTime,uProg,uPulse,uSize,uPtrOn;
uniform vec2 uLens,uPtr;
uniform mat3 uRot;
varying float vHeat;
varying float vA;
${NOISE}
void main(){
float s=smoothstep(0.0,1.0,uProg);
vec3 chaos=aDir*(0.25+pow(aRnd.x,0.6)*1.35);
float lat=(aRnd.y-3.0)*0.34;
float lon=aRnd.z*6.2831853+uTime*(0.16+0.05*(aRnd.y-3.0))*(mod(aRnd.y,2.0)<1.0?1.0:-1.0);
float rr=1.05+(aRnd.x-0.5)*0.16;
vec3 band=vec3(cos(lat)*cos(lon),sin(lat),cos(lat)*sin(lon))*rr;
vec3 p=mix(chaos,band,s*0.94);
p+=curl(p*1.1+vec3(0.0,uTime*0.1,uTime*0.05))*mix(0.6,0.1,s)*0.35;
float r=length(p);
float wave=exp(-pow((r-uPulse*2.4)*5.0,2.0))*(1.0-uPulse);
p+=normalize(p)*wave*0.32;
vec3 wp=uRot*p;
vec2 d=wp.xy-uPtr;
float dl=length(d);
wp.xy+=(d/max(dl,1e-3))*uPtrOn*0.32*exp(-dl*dl*5.0)*step(0.0,wp.z+0.3);
float depth=${DISTANCE.toFixed(1)}-wp.z;
gl_Position=vec4(wp.xy*uLens,0.0,depth);
gl_PointSize=(1.4+aRnd.w*2.2)*uSize*(5.2/depth);
vHeat=clamp(1.3-r*0.8,0.0,1.0)+wave*1.5;
vA=0.55+0.45*s;
}`;

const FRAG = `
precision mediump float;
uniform vec3 uC0,uC1,uC2;
varying float vHeat;
varying float vA;
void main(){
float a=smoothstep(0.5,0.0,length(gl_PointCoord-0.5));
vec3 col=mix(uC0,uC1,smoothstep(0.0,0.6,vHeat));
col=mix(col,uC2,smoothstep(0.55,1.0,vHeat));
gl_FragColor=vec4(col*a*vA,a*vA);
}`;

export function createCore(canvas: HTMLCanvasElement, colors: [Rgb, Rgb, Rgb], points: number): Core | null {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: true, powerPreference: 'high-performance' });
  if (!gl) return null;

  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  // A driver that rejects the shader leaves the static rings and the figures,
  // which is the page as it reads without JavaScript: nothing to apologise for.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const dir = new Float32Array(points * 3);
  const rnd = new Float32Array(points * 4);
  for (let i = 0; i < points; i += 1) {
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    dir.set([s * Math.cos(th), u, s * Math.sin(th)], i * 3);
    rnd.set([Math.random(), Math.floor(Math.random() * 7), Math.random(), Math.random() ** 3], i * 4);
  }
  const attribute = (name: string, data: Float32Array, size: number) => {
    const at = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
  };
  attribute('aDir', dir, 3);
  attribute('aRnd', rnd, 4);

  const U = (name: string) => gl.getUniformLocation(program, name);
  const uTime = U('uTime');
  const uProg = U('uProg');
  const uPulse = U('uPulse');
  const uSize = U('uSize');
  const uPtrOn = U('uPtrOn');
  const uLens = U('uLens');
  const uPtr = U('uPtr');
  const uRot = U('uRot');
  gl.uniform3fv(U('uC0'), colors[0]);
  gl.uniform3fv(U('uC1'), colors[1]);
  gl.uniform3fv(U('uC2'), colors[2]);

  // Additive light: where points overlap, the core burns hotter.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);

  let lensX = 1;
  let lensY = 1;
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    // The lens is fitted to the dial, not to the canvas: the cloud keeps its
    // size against the rings whatever shape the panel takes.
    const dial = Math.min(w, h, DIAL);
    lensX = (FOCAL * dial) / w;
    lensY = (FOCAL * dial) / h;
    gl.uniform2f(uLens, lensX, lensY);
    gl.uniform1f(uSize, dpr * (dial / DIAL));
  };
  resize();
  new ResizeObserver(() => { resize(); if (!raf) draw(); }).observe(canvas);

  const self: Core = {
    prog: 1,
    pulse() { pulse = 0; if (!raf) draw(); },
    point(x, y, on) { ptrX = x; ptrY = y; ptrOn = on; },
    start() { if (!raf) { then = 0; raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
  };

  let raf = 0;
  let then = 0;
  let time = 0;
  let shown = -1;
  let pulse = 1;
  let spin = 0;
  let ptrX = 0;
  let ptrY = 0;
  let ptrOn = false;
  let push = 0;
  const rot = new Float32Array(9);

  function draw(dt = 0) {
    time += dt;
    // The first frame starts on the value, later ones ease toward it.
    shown = shown < 0 ? self.prog : shown + (self.prog - shown) * Math.min(1, dt * 4);
    pulse = Math.min(1, pulse + dt * 0.55);
    push += ((ptrOn ? 1 : 0) - push) * Math.min(1, dt * 4);
    spin += dt * 0.08;

    const ax = 0.32 + ptrY * 0.08;
    const cx = Math.cos(ax);
    const sx = Math.sin(ax);
    const cy = Math.cos(spin);
    const sy = Math.sin(spin);
    const cz = Math.cos(-0.18);
    const sz = Math.sin(-0.18);
    // Rx · Ry · Rz, column-major.
    rot.set([
      cy * cz, cx * sz + sx * sy * cz, sx * sz - cx * sy * cz,
      -cy * sz, cx * cz - sx * sy * sz, sx * cz + cx * sy * sz,
      sy, -sx * cy, cx * cy,
    ]);
    gl.uniformMatrix3fv(uRot, false, rot);
    gl.uniform1f(uTime, time);
    gl.uniform1f(uProg, shown);
    gl.uniform1f(uPulse, pulse);
    gl.uniform1f(uPtrOn, push);
    // The pointer, taken from clip space to the plane through the core's centre.
    gl.uniform2f(uPtr, (ptrX * DISTANCE) / lensX, (ptrY * DISTANCE) / lensY);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, points);
  }

  function frame(now: number) {
    const dt = then ? Math.min(0.05, (now - then) / 1000) : 0;
    then = now;
    draw(dt);
    raf = requestAnimationFrame(frame);
  }

  // One still frame even if nobody ever calls start(): a paused pulse shows the
  // state of the market, it just does not move.
  shown = -1;
  time = 40;
  requestAnimationFrame(() => { if (!raf) draw(); });
  return self;
}
