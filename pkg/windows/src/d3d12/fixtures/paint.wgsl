// One triangle over the whole target, in one color. The group also has what only the compute stage of another pipeline uses.
struct Paint { color: vec4f, depth: f32 }
@group(1) @binding(2) var<uniform> paint: Paint;

@vertex fn cover(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, paint.depth, 1.0);
}
@fragment fn fill() -> @location(0) vec4f { return paint.color; }

struct Three { @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4u }
@fragment fn fill_three() -> Three { return Three(paint.color, paint.color * 0.5, vec4u(paint.color * 255.0)); }
