// Owns the graphics context: loads the paintings, and draws a Scene. The bending is done by shader.ts, so a frame
// costs JavaScript only the pose numbers and the few hundred points of her mouth, lashes and marks.
import { Asset } from 'expo-asset';
import type { ExpoWebGLRenderingContext } from 'expo-gl';
import { PixelRatio } from 'react-native';
import { ART } from './art';
import { CAST } from './cast';
import { bitMeshes, eyeState, faceFeatures, skyStars, thinkingDots, type Feature } from './features';
import { placement, stagePlacement, type Placement } from './placement';
import { FRAGMENT, MAX_BROWS, MAX_PARTS, VERTEX } from './shader';
import { discMesh } from './shapes';
import type { Box, CharacterArt, CharacterDef, CharacterId, Scene, Vec } from './types';
import { clamp, weigh, type Weights } from './weights';
import { warp } from './warp';

export { placement } from './placement';

export interface Renderer {
  /** Loads her if she isn't loaded yet. Until then the stage shows only the sky. */
  setCharacter(id: CharacterId): Promise<void>;
  /** Size of the stage in points. */
  resize(w: number, h: number): void;
  draw(s: Scene): void;
  /**
   * Milliseconds the graphics queue is behind. Waits for it, so only the bench calls this: expo-gl's queue stands still
   * while the app is inactive, and a wait begun then would freeze JavaScript until it is back.
   */
  lag(): number;
  dispose(): void;
}

const PICTURE_GRID = 52;
const EYE_GRID = 12;
/** Floats per vertex of a sheet: position, uv, head weights, twelve part weights. */
const SHEET_STRIDE = 20;
/** Floats per vertex of a feature: position, colour. */
const FEATURE_STRIDE = 6;
const FLOAT = 4;

const ATTRIBUTES = ['a_pos', 'a_uv', 'a_base', 'a_p0', 'a_p1', 'a_p2', 'a_colour'] as const;
const [POS, UV, BASE, P0, P1, P2, COLOUR] = ATTRIBUTES.map((_, i) => i);
const UNIFORMS = [
  'u_view', 'u_pin', 'u_eye', 'u_gaze', 'u_isEye', 'u_turn', 'u_move', 'u_shape', 'u_browPose', 'u_mid', 'u_stand',
  'u_part', 'u_brow', 'u_image', 'u_lid', 'u_flat',
] as const;

/** A painting or an eye, stretched over a grid. */
interface Sheet {
  texture: WebGLTexture;
  vertices: WebGLBuffer;
  indices: WebGLBuffer;
  count: number;
}

interface Loaded {
  character: CharacterDef;
  art: CharacterArt;
  base: Sheet;
  eyes: Sheet[];
  /** Weights where features are stuck, by their `at`. */
  pins: Map<Vec, Weights>;
  brows: Float32Array;
  compare: { at: Vec; weights: Weights }[];
}

/** One feature's stretch of the shared buffer. */
interface Range {
  first: number;
  count: number;
  at: Vec;
  weights: Weights | null;
  /** False for the bench's dots, which are single points and not stickers. */
  sticker: boolean;
}

export function createRenderer(gl: ExpoWebGLRenderingContext): Renderer {
  const program = link(gl);
  gl.useProgram(program);
  const u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)])) as Record<
    (typeof UNIFORMS)[number],
    WebGLUniformLocation | null
  >;
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.activeTexture(gl.TEXTURE0);
  gl.uniform1i(u.u_image, 0);

  const featureVertices = gl.createBuffer()!;
  const featureIndices = gl.createBuffer()!;
  // Grown when a frame needs more, never per frame.
  let vertexData = new Float32Array(4096 * FEATURE_STRIDE);
  let indexData = new Uint16Array(4096 * 4);
  const partData = new Float32Array(MAX_PARTS * 4);

  const loading = new Map<CharacterId, Promise<void>>();
  const loaded = new Map<CharacterId, Loaded>();
  let width = 1;
  let height = 1;
  let disposed = false;

  function sheet(c: CharacterDef, image: Asset, box: Box, n: number): Sheet {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // expo-gl reads the file itself from an object with a localUri.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image as unknown as TexImageSource);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const side = n + 1;
    const vertices = new Float32Array(side * side * SHEET_STRIDE);
    const indices = new Uint16Array(n * n * 6);
    let o = 0;
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const a = j * side + i;
        const x = box[0] + (box[2] * i) / n;
        const y = box[1] + (box[3] * j) / n;
        const w = weigh(c, x, y);
        vertices.set([x, y, i / n, j / n, w.h, w.dome, w.rim, 0, ...w.p], a * SHEET_STRIDE);
        if (i < n && j < n) {
          indices.set([a, a + 1, a + side, a + 1, a + side + 1, a + side], o);
          o += 6;
        }
      }
    }
    const vertexBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const indexBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    return { texture, vertices: vertexBuffer, indices: indexBuffer, count: indices.length };
  }

  async function load(id: CharacterId): Promise<void> {
    const c = CAST[id];
    const art = ART[id];
    const images = await Promise.all([art.image, ...art.eyes.map((e) => e.image)].map((m) => Asset.fromModule(m).downloadAsync()));
    if (disposed) return;
    const brows = new Float32Array(MAX_BROWS * 4);
    c.brows?.forEach(([x, y, r], i) => brows.set([x, y, r, x < c.mid[0] ? -1 : 1], i * 4));
    const pins = [c.mouth.at, ...c.cheeks, ...(c.browAt ?? []), ...art.eyes.map((e) => e.c)];
    // Clear of the face's midline, where a puffed cheek pulls the two sides apart. Painted brows get one each.
    const across = [0.14, 0.34, 0.62, 0.86];
    const down = [0.14, 0.38, 0.62, 0.86];
    const points: Vec[] = across.flatMap((x) => down.map((y): Vec => [x * art.w, y * art.h]));
    c.brows?.forEach(([x, y]) => points.push([x + 8, y]));
    loaded.set(id, {
      character: c,
      art,
      base: sheet(c, images[0], art.box, PICTURE_GRID),
      eyes: art.eyes.map((e, i) => sheet(c, images[i + 1], e.box, EYE_GRID)),
      pins: new Map(pins.map((at) => [at, weigh(c, at[0], at[1])])),
      brows,
      compare: points.map((at) => ({ at, weights: weigh(c, at[0], at[1]) })),
    });
  }

  function drawSheet(s: Sheet): void {
    gl.bindTexture(gl.TEXTURE_2D, s.texture);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.vertices);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s.indices);
    const stride = SHEET_STRIDE * FLOAT;
    gl.vertexAttribPointer(POS, 2, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(UV, 2, gl.FLOAT, false, stride, 2 * FLOAT);
    gl.vertexAttribPointer(BASE, 4, gl.FLOAT, false, stride, 4 * FLOAT);
    gl.vertexAttribPointer(P0, 4, gl.FLOAT, false, stride, 8 * FLOAT);
    gl.vertexAttribPointer(P1, 4, gl.FLOAT, false, stride, 12 * FLOAT);
    gl.vertexAttribPointer(P2, 4, gl.FLOAT, false, stride, 16 * FLOAT);
    gl.drawElements(gl.TRIANGLES, s.count, gl.UNSIGNED_SHORT, 0);
  }

  function arrays(on: readonly number[], off: readonly number[]): void {
    for (const a of on) gl.enableVertexAttribArray(a);
    for (const a of off) gl.disableVertexAttribArray(a);
  }

  /** Every feature of the frame goes into one buffer in one upload. Returns where each one is. */
  function upload(groups: { features: Feature[]; pins?: Map<Vec, Weights>; sticker?: boolean }[]): Range[][] {
    let vertices = 0;
    let indices = 0;
    for (const g of groups) {
      for (const { mesh } of g.features) {
        vertices += mesh.xy.length / 2;
        indices += mesh.index.length;
      }
    }
    if (vertices * FEATURE_STRIDE > vertexData.length) vertexData = new Float32Array(vertices * 2 * FEATURE_STRIDE);
    if (indices > indexData.length) indexData = new Uint16Array(indices * 2);

    let v = 0;
    let n = 0;
    const ranges = groups.map((g) =>
      g.features.map(({ at, mesh }): Range => {
        const first = n;
        const start = v / FEATURE_STRIDE;
        for (let i = 0; i < mesh.xy.length / 2; i++) {
          vertexData[v++] = mesh.xy[i * 2];
          vertexData[v++] = mesh.xy[i * 2 + 1];
          for (let k = 0; k < 4; k++) vertexData[v++] = mesh.rgba[i * 4 + k];
        }
        for (const i of mesh.index) indexData[n++] = start + i;
        return { first, count: mesh.index.length, at, weights: g.pins?.get(at) ?? null, sticker: g.sticker ?? true };
      }),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, featureVertices);
    gl.bufferData(gl.ARRAY_BUFFER, vertexData.subarray(0, v), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, featureIndices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexData.subarray(0, n), gl.DYNAMIC_DRAW);
    return ranges;
  }

  function view(p: Placement): void {
    gl.uniform4f(u.u_view, (2 * p.scale) / width, (-2 * p.scale) / height, (2 * p.x) / width - 1, 1 - (2 * p.y) / height);
  }

  function drawFeatures(ranges: Range[], where: Placement): void {
    if (!ranges.length) return;
    view(where);
    gl.uniform1f(u.u_flat, 1);
    gl.uniform1f(u.u_isEye, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, featureVertices);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, featureIndices);
    arrays([POS, COLOUR], [UV, BASE, P0, P1, P2]);
    gl.vertexAttribPointer(POS, 2, gl.FLOAT, false, FEATURE_STRIDE * FLOAT, 0);
    gl.vertexAttribPointer(COLOUR, 4, gl.FLOAT, false, FEATURE_STRIDE * FLOAT, 2 * FLOAT);
    for (const { at, count, first, sticker, weights: w } of ranges) {
      gl.uniform4f(u.u_pin, at[0], at[1], sticker ? 1 : 0, w ? 1 : 0);
      if (w) {
        const p = (i: number) => w.p[i] ?? 0;
        gl.vertexAttrib4f(BASE, w.h, w.dome, w.rim, 0);
        gl.vertexAttrib4f(P0, p(0), p(1), p(2), p(3));
        gl.vertexAttrib4f(P1, p(4), p(5), p(6), p(7));
        gl.vertexAttrib4f(P2, p(8), p(9), p(10), p(11));
      }
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, first * 2);
    }
  }

  function setPose(l: Loaded, s: Scene): void {
    const c = l.character;
    const { angles, breath, calm, pose, t } = s.bend;
    const tilt = pose.tilt + pose.lean * 0.4;
    gl.uniform4f(u.u_turn, pose.yaw, pose.pitch, Math.cos(tilt), Math.sin(tilt));
    gl.uniform4f(u.u_move, pose.hx, pose.hy, pose.lean, pose.by);
    gl.uniform4f(u.u_shape, pose.sq, pose.grow, breath, pose.puff);
    gl.uniform4f(u.u_browPose, pose.browY, pose.browA, c.cheeks[0][1], c.float ? Math.sin(t * 1.7) * 7 * calm : 0);
    gl.uniform4f(u.u_mid, c.mid[0], c.mid[1], c.float ? 1 : 0, 0);
    gl.uniform4f(u.u_stand, c.neck[0], c.neck[1], c.foot[0], c.foot[1]);
    partData.fill(0);
    c.parts.forEach(({ piv }, i) => {
      partData[i * 4] = Math.cos(angles[i]) - 1;
      partData[i * 4 + 1] = Math.sin(angles[i]);
      partData[i * 4 + 2] = piv[0];
      partData[i * 4 + 3] = piv[1];
    });
    gl.uniform4fv(u.u_part, partData);
    gl.uniform4fv(u.u_brow, l.brows);
  }

  function drawPainting(l: Loaded, s: Scene, where: Placement): void {
    const { pose } = s.bend;
    view(where);
    gl.uniform1f(u.u_flat, 0);
    gl.uniform1f(u.u_isEye, 0);
    gl.uniform4f(u.u_pin, 0, 0, 0, 1);
    gl.uniform4f(u.u_lid, 0, 0, 0, 0);
    arrays([POS, UV, BASE, P0, P1, P2], [COLOUR]);
    drawSheet(l.base);

    gl.uniform1f(u.u_isEye, 1);
    l.art.eyes.forEach((e, i) => {
      const { lid, lidLine } = eyeState(l.character, e, pose, s.blink);
      if (lid < 0.13) return;
      gl.uniform4f(u.u_eye, e.c[0], e.c[1], e.r[0], e.r[1]);
      gl.uniform4f(u.u_gaze, pose.wide, pose.gx * 6.5, pose.gy * 5.5, l.character.led ? clamp(lid, 0.06, 1.05) : 1);
      if (lidLine) gl.uniform4f(u.u_lid, lidLine[0], lidLine[1], lidLine[2], 1);
      else gl.uniform4f(u.u_lid, 0, 0, 0, 0);
      drawSheet(l.eyes[i]);
    });
  }

  return {
    setCharacter(id) {
      let promise = loading.get(id);
      if (!promise) {
        promise = load(id).catch((e: unknown) => {
          loading.delete(id); // so that asking again tries again
          throw e;
        });
        loading.set(id, promise);
      }
      return promise;
    },
    resize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
    },
    draw(s) {
      if (disposed) return;
      // Not gl.drawingBufferWidth: expo-gl sets that once, at creation, and the stage shrinks when the keyboard opens.
      const px = PixelRatio.get();
      gl.viewport(0, 0, Math.round(width * px), Math.round(height * px));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const l = loaded.get(s.character.id);
      const { t } = s.bend;
      const stage = stagePlacement(width, height);
      const plain = { scale: 1, x: 0, y: 0 };
      const face = l ? faceFeatures(l.character, l.art, s.bend.pose, s.blink, t) : [];
      const over = [...(s.thinking ? thinkingDots(t) : []), ...bitMeshes(s.bits)];
      const dots = l && s.compare ? l.compare : [];
      const where = l ? placement(l.character, l.art, width, height) : plain;
      const [sky, marks, floating, byShader, byWarp] = upload([
        { features: skyStars(width, height, t) },
        { features: face, pins: l?.pins },
        { features: over },
        {
          features: dots.map(({ at }) => ({ at, mesh: discMesh(0, 0, 9, '#FF0033') })),
          pins: new Map(dots.map((d) => [d.at, d.weights])),
          sticker: false,
        },
        {
          features: dots.map(({ at, weights }) => ({
            at: warp(s.character, s.bend, at[0], at[1], weights),
            mesh: discMesh(0, 0, 5, '#FFFFFF'),
          })),
        },
      ]);

      drawFeatures(sky, plain);
      if (l) {
        setPose(l, s);
        drawPainting(l, s, where);
        drawFeatures(marks, where);
      }
      drawFeatures(floating, stage);
      drawFeatures(byShader, where);
      drawFeatures(byWarp, where);
      gl.flush();
      gl.endFrameEXP();
    },
    lag() {
      const before = performance.now();
      gl.getError();
      return performance.now() - before;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const l of loaded.values()) {
        for (const s of [l.base, ...l.eyes]) {
          gl.deleteTexture(s.texture);
          gl.deleteBuffer(s.vertices);
          gl.deleteBuffer(s.indices);
        }
      }
      loaded.clear();
      gl.deleteBuffer(featureVertices);
      gl.deleteBuffer(featureIndices);
      gl.deleteProgram(program);
      gl.flush();
    },
  };
}

function link(gl: ExpoWebGLRenderingContext): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(program, shader);
  }
  ATTRIBUTES.forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`shader: ${gl.getProgramInfoLog(program)}`);
  return program;
}
