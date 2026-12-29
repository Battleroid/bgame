// A triangle over the whole target that says which vertex and which instance it was drawn as.
struct Out { @builtin(position) at: vec4f, @location(0) @interpolate(flat) number: vec2u }

@vertex fn whole(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let corner = v % 3u;
  return Out(vec4f(f32(corner & 1u) * 4.0 - 1.0, f32(corner >> 1u) * 4.0 - 1.0, 0.5, 1.0), vec2u(v, i));
}
@fragment fn tell(in: Out) -> @location(0) vec4u { return vec4u(in.number, vec2u(in.at.xy)); }
