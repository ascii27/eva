// The bend on the graphics card: warp.ts in GLSL. Change both or neither; the bench's Compare lays one over the other.
//
// One program draws everything:
//   the painting   each vertex carries its own weights
//   an eye layer   the same, after the eye itself has moved (gaze, widening, squash)
//   a feature      a shape stuck to one point of the painting, bent with that point's weights
//   the sky        shapes on the stage, not bent at all

export const MAX_PARTS = 12;
export const MAX_BROWS = 2;

const partTurns = Array.from({ length: MAX_PARTS }, (_, i) => {
  const weight = `a_p${Math.floor(i / 4)}.${'xyzw'[i % 4]}`;
  return `  p += turn(u_part[${i}], ${weight}, p0);`;
}).join('\n');

const browLifts = Array.from({ length: MAX_BROWS }, (_, i) => `    p.y += brow(u_brow[${i}], p0);`).join('\n');

export const VERTEX = `
precision highp float;
attribute vec2 a_pos;
attribute vec2 a_uv;
attribute vec4 a_base;   // follows the head, dome, rim, unused
attribute vec4 a_p0;     // how much it follows each loose part
attribute vec4 a_p1;
attribute vec4 a_p2;
attribute vec4 a_colour;

uniform vec4 u_view;     // painting to clip space: scale x, scale y, offset x, offset y
uniform vec4 u_pin;      // where a feature is stuck; z: 1 for a feature; w: 1 to bend, 0 for the sky
uniform vec4 u_eye;      // centre and radii of the eye being drawn
uniform vec4 u_gaze;     // eye layer: widen, shift x, shift y, squash
uniform float u_isEye;

uniform vec4 u_turn;     // yaw, pitch, cos and sin of the head's tilt
uniform vec4 u_move;     // head x, head y, lean, body y
uniform vec4 u_shape;    // squash, grow, breath, puff
uniform vec4 u_browPose; // lift, angle, height of the cheeks, floating height
uniform vec4 u_mid;      // middle of the face; z: 1 if she floats
uniform vec4 u_stand;    // neck, foot
uniform vec4 u_part[${MAX_PARTS}]; // cos - 1, sin, pivot
uniform vec4 u_brow[${MAX_BROWS}]; // centre, radius (0 for none), side

varying vec2 v_uv;
varying vec2 v_eye;
varying vec4 v_colour;

vec2 turn(vec4 part, float weight, vec2 p0) {
  vec2 d = p0 - part.zw;
  return weight * step(0.004, weight) * vec2(d.x * part.x - d.y * part.y, d.x * part.y + d.y * part.x);
}

float brow(vec4 b, vec2 p0) {
  if (b.z <= 0.0) return 0.0;
  float k = 1.0 - smoothstep(b.z * 0.55, b.z, distance(p0, b.xy));
  return k * (u_browPose.x * 0.8 + (p0.x - b.x) * b.w * u_browPose.y * 0.42);
}

vec2 bend(vec2 p0) {
  float h = a_base.x;
  float dome = a_base.y;
  float rim = a_base.z;
  vec2 p = p0;
${partTurns}
  // A feature is a rigid sticker: the painted brows and the puffed cheeks move it whole, never pull it apart.
  vec2 anchor = mix(p0, u_pin.xy, u_pin.z);
  if (h > 0.5 && u_pin.z < 0.5) {
${browLifts}
  }
  if (h > 0.002) {
    float y = (anchor.y - u_browPose.z - 6.0) / 26.0;
    float puff = u_shape.w * 5.0 * exp(-y * y) * dome;
    p.x += h * (u_turn.x * (17.0 * dome - 9.0 * rim) + puff * sign(anchor.x - u_mid.x) * 1.6);
    p.y += h * u_turn.y * (13.0 * dome - 6.0 * rim);
    vec2 d = (p - u_stand.xy) * vec2(1.0 - u_shape.x * 0.6, 1.0 + u_shape.x * 0.8);
    vec2 head = u_stand.xy + vec2(d.x * u_turn.z - d.y * u_turn.w, d.x * u_turn.w + d.y * u_turn.z);
    head += vec2(u_move.x * 2.2, u_move.y * 2.0 - u_shape.z * 2.2);
    p = mix(p, head, h);
  }
  vec2 foot = u_stand.zw;
  float up = clamp((foot.y - p.y) / (foot.y - u_stand.y), 0.0, 2.5);
  float held = mix(smoothstep(0.0, 0.5, up), 1.0, u_mid.z);
  float grow = 1.0 + u_shape.y;
  float c = (p0.y - (u_stand.y + foot.y) * 0.5) / 60.0;
  float chest = exp(-c * c) * (1.0 - h);
  return vec2(
    foot.x + (p.x - foot.x) * (1.0 + u_shape.z * 0.012 * chest) * grow + u_move.z * up * 62.0,
    foot.y + (p.y - foot.y) * (1.0 - u_shape.x * 0.12) * grow + u_move.w * 2.2 * held + u_browPose.w
  );
}

void main() {
  vec2 p = u_pin.xy + a_pos;
  v_uv = a_uv;
  v_colour = a_colour;
  v_eye = p - u_eye.xy;
  if (u_isEye > 0.5) {
    // The iris slides further than its rim, so the eye looks round.
    vec2 r = v_eye / u_eye.zw;
    float k = pow(max(0.0, 1.0 - dot(r, r) * 0.85), 1.2);
    p = u_eye.xy + (v_eye * u_gaze.x + u_gaze.yz * k) * vec2(1.0, u_gaze.w);
  }
  if (u_pin.w > 0.5) p = bend(p);
  gl_Position = vec4(p * u_view.xy + u_view.zw, 0.0, 1.0);
}
`;

export const FRAGMENT = `
precision highp float;
uniform sampler2D u_image;
uniform vec4 u_lid;      // the lid's edge, y = x + y * e^2 + z * e; w: 1 when there is one
uniform float u_flat;    // 1 for a plain colour
varying vec2 v_uv;
varying vec2 v_eye;
varying vec4 v_colour;

void main() {
  if (u_flat > 0.5) {
    gl_FragColor = v_colour;
    return;
  }
  vec4 c = texture2D(u_image, v_uv);
  if (u_lid.w > 0.5) {
    c *= smoothstep(-0.8, 0.8, v_eye.y - (u_lid.x + u_lid.y * v_eye.x * v_eye.x + u_lid.z * v_eye.x));
  }
  gl_FragColor = c;
}
`;
