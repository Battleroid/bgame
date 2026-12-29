// Vertices from buffers, two targets, and a depth that can be read while it is tested against.
struct Look { tint: vec4f, }
@group(0) @binding(0) var<uniform> look: Look;
@group(1) @binding(0) var seen: texture_depth_2d;

struct In { @location(0) at: vec3f, @location(1) color: vec4f, @location(2) id: u32 }
struct Out { @builtin(position) at: vec4f, @location(0) color: vec4f, @location(1) @interpolate(flat) id: u32 }
struct Both { @location(0) color: vec4f, @location(1) id: u32 }

@vertex fn stand(in: In) -> Out { return Out(vec4f(in.at, 1.0), in.color, in.id); }
@fragment fn paint(in: Out) -> @location(0) vec4f { return in.color * look.tint; }
@fragment fn both(in: Out) -> Both { return Both(in.color * look.tint, in.id); }
@fragment fn see(in: Out) -> @location(0) vec4f { return vec4f(textureLoad(seen, vec2u(in.at.xy), 0), in.at.z, 0.0, 1.0); }
