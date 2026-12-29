// As many uniform buffers with a dynamic offset as one pipeline may have. A pixel column shows one of them.
@group(0) @binding(0) var<uniform> a: vec4f;
@group(0) @binding(1) var<uniform> b: vec4f;
@group(0) @binding(2) var<uniform> c: vec4f;
@group(0) @binding(3) var<uniform> d: vec4f;
@group(1) @binding(0) var<uniform> e: vec4f;
@group(1) @binding(1) var<uniform> f: vec4f;
@group(1) @binding(2) var<uniform> g: vec4f;
@group(1) @binding(3) var<uniform> h: vec4f;

@vertex fn cover(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    return vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0);
}

@fragment fn show(@builtin(position) at: vec4f) -> @location(0) vec4f {
    switch u32(at.x) {
        case 0u: { return a; }
        case 1u: { return b; }
        case 2u: { return c; }
        case 3u: { return d; }
        case 4u: { return e; }
        case 5u: { return f; }
        case 6u: { return g; }
        case 7u: { return h; }
        default: { return vec4f(); }
    }
}
