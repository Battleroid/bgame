// Vertices and instances from buffers.
struct In { @location(0) at: vec3f, @location(3) color: vec4f, @location(5) shift: vec2f }
struct Out { @builtin(position) at: vec4f, @location(0) color: vec4f }
@vertex fn place(v: In) -> Out { return Out(vec4f(v.at.xy + v.shift, v.at.z, 1.0), v.color); }
@fragment fn show(v: Out) -> @location(0) vec4f { return v.color; }
