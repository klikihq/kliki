/** Draws flat pieces in a 3D room, one still at a time. */
export type Tex = { gl: WebGLTexture; w: number; h: number };
export type Camera = {
  x: number;
  y: number;
  zoom: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Moves the whole view on the screen, to make room for words. */
  ox: number;
  oy: number;
};
export type Quad = {
  x: number;
  y: number;
  z?: number;
  w: number;
  h: number;
  rx?: number;
  ry?: number;
  rz?: number;
  /** Makes it larger or smaller around its middle. */
  scale?: number;
  alpha?: number;
  radius?: number;
  tex?: Tex;
  /** Part of the texture, 0 to 1. */
  uv?: [number, number, number, number];
  color?: [number, number, number];
  /** Softness of a shadow of this size. */
  blur?: number;
  /** Fixed to the screen instead of standing in the room. */
  flat?: boolean;
  dim?: number;
};

const VERTEX = `#version 300 es
in vec2 corner; uniform vec3 at; uniform vec2 size; uniform float pad; uniform vec3 turn;
uniform vec4 cam; uniform vec4 look; uniform bool flat_; uniform vec2 screen; out vec2 p; out vec2 uvp;
mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}
mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);}
mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
void main(){
  p=corner*(size+2.*pad); uvp=p/size+.5;
  vec3 v=rz(turn.z)*ry(turn.y)*rx(turn.x)*vec3(p,0.)+at;
  if(flat_){v.xy-=screen*.5;gl_Position=vec4(v.x/(screen.x*.5),-v.y/(screen.y*.5),0.,1.);return;}
  v.xy-=cam.xy; v=rx(look.y)*ry(look.x)*rz(look.z)*v*cam.z;
  float w=1.-v.z/2600.; vec2 o=vec2(cam.w,look.w);
  gl_Position=vec4((v.xy+o*w)/(screen*.5)*vec2(1,-1),0.,max(w,.02));
}`;
const FRAGMENT = `#version 300 es
precision highp float; in vec2 p; in vec2 uvp; uniform vec2 size; uniform float radius,alpha,blur,dim;
uniform sampler2D tex; uniform bool textured; uniform vec4 uv; uniform vec3 color; out vec4 o;
float box(vec2 q,vec2 b,float r){vec2 d=abs(q)-b+r;return min(max(d.x,d.y),0.)+length(max(d,0.))-r;}
void main(){
  float d=box(p,size*.5,min(radius,min(size.x,size.y)*.5));
  if(blur>0.){float s=1.-smoothstep(-blur,blur,d);o=vec4(color,1.)*s*s*alpha;return;}
  float m=clamp(.5-d/max(fwidth(d),1e-4),0.,1.);
  vec4 c=textured?texture(tex,mix(uv.xy,uv.zw,clamp(uvp,0.,1.))):vec4(color,1.);
  o=vec4(c.rgb*(1.-dim),c.a)*alpha*m;
}`;

/** This browser or computer can't draw it. */
export class NoStage extends Error {}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly at: (name: string) => WebGLUniformLocation | null;
  cam: Camera = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0, roll: 0, ox: 0, oy: 0 };

  /** `pixels`: how many real pixels one of ours has. */
  constructor(
    readonly width: number,
    readonly height: number,
    pixels = 1,
    canvas = document.createElement('canvas'),
  ) {
    this.canvas = canvas;
    this.canvas.width = Math.round((width * pixels) / 2) * 2;
    this.canvas.height = Math.round((height * pixels) / 2) * 2;
    const gl = this.canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      alpha: false,
      antialias: false,
    });
    if (!gl) throw new NoStage();
    this.gl = gl;
    const program = gl.createProgram();
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader)!);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    const known = new Map<string, WebGLUniformLocation | null>();
    this.at = (name) => {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
      return known.get(name)!;
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const c = [-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5];
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(c), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.uniform2f(this.at('screen'), width, height);
  }

  /** `into` replaces an earlier one, for drawings that change with every still. */
  texture(source: HTMLCanvasElement | OffscreenCanvas | ImageBitmap, into?: Tex): Tex {
    const { gl } = this;
    const tex = into ?? { gl: gl.createTexture(), w: 0, h: 0 };
    tex.w = source.width;
    tex.h = source.height;
    gl.bindTexture(gl.TEXTURE_2D, tex.gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return tex;
  }

  free(tex: Tex) {
    this.gl.deleteTexture(tex.gl);
  }

  /** Whether the graphics card gave up on us, for example after the computer slept. */
  get lost(): boolean {
    return this.gl.isContextLost();
  }

  close() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  draw(quad: Quad) {
    const { scale = 1 } = quad;
    const q = scale === 1 ? quad : { ...quad, w: quad.w * scale, h: quad.h * scale };
    const { gl, at, cam } = this;
    const alpha = Math.min(1, q.alpha ?? 1);
    if (alpha <= 0.002 || q.w <= 0 || q.h <= 0) return;
    gl.uniform3f(at('at'), q.x, q.y, q.z ?? 0);
    gl.uniform2f(at('size'), q.w, q.h);
    gl.uniform1f(at('pad'), q.blur ? q.blur : 1.5);
    gl.uniform3f(at('turn'), q.rx ?? 0, q.ry ?? 0, q.rz ?? 0);
    gl.uniform4f(at('cam'), cam.x, cam.y, cam.zoom, cam.ox);
    gl.uniform4f(at('look'), cam.yaw, cam.pitch, cam.roll, cam.oy);
    gl.uniform1i(at('flat_'), q.flat ? 1 : 0);
    gl.uniform1f(at('radius'), q.radius ?? 0);
    gl.uniform1f(at('alpha'), alpha);
    gl.uniform1f(at('blur'), q.blur ?? 0);
    gl.uniform1f(at('dim'), q.dim ?? 0);
    gl.uniform1i(at('textured'), q.tex ? 1 : 0);
    gl.uniform4f(at('uv'), ...(q.uv ?? ([0, 0, 1, 1] as const)));
    gl.uniform3f(at('color'), ...(q.color ?? ([0, 0, 0] as const)));
    if (q.tex) gl.bindTexture(gl.TEXTURE_2D, q.tex.gl);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
