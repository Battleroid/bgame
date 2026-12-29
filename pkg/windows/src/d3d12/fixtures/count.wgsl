// Which vertex and which instance a draw begins with, as the shader sees them.
struct Out { @builtin(position) at: vec4f, @location(0) @interpolate(flat, first) which: u32 }
@vertex fn number(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Out {
  let k = i % 3u;
  return Out(vec4f(f32(k & 1u) * 4.0 - 1.0, f32(k >> 1u) * 4.0 - 1.0, 0.0, 1.0), i + n * 1000u);
}
@fragment fn tell(v: Out) -> @location(0) vec4u { return vec4u(v.which, 0u, 0u, 1u); }
