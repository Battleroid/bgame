// As much as one fragment shader may have bound: 12 uniform buffers, 16 textures, 16 samplers.
@group(0) @binding(0) var<uniform> u_a: vec4f;
@group(0) @binding(1) var<uniform> u_b: vec4f;
@group(0) @binding(2) var<uniform> u_c: vec4f;
@group(0) @binding(3) var<uniform> u_d: vec4f;
@group(0) @binding(4) var<uniform> u_e: vec4f;
@group(0) @binding(5) var<uniform> u_f: vec4f;
@group(0) @binding(6) var<uniform> u_g: vec4f;
@group(0) @binding(7) var<uniform> u_h: vec4f;
@group(0) @binding(8) var<uniform> u_i: vec4f;
@group(0) @binding(9) var<uniform> u_j: vec4f;
@group(0) @binding(10) var<uniform> u_k: vec4f;
@group(0) @binding(11) var<uniform> u_l: vec4f;

@group(1) @binding(0) var t_a: texture_2d<f32>;
@group(1) @binding(1) var t_b: texture_2d<f32>;
@group(1) @binding(2) var t_c: texture_2d<f32>;
@group(1) @binding(3) var t_d: texture_2d<f32>;
@group(1) @binding(4) var t_e: texture_2d<f32>;
@group(1) @binding(5) var t_f: texture_2d<f32>;
@group(1) @binding(6) var t_g: texture_2d<f32>;
@group(1) @binding(7) var t_h: texture_2d<f32>;
@group(1) @binding(8) var t_i: texture_2d<f32>;
@group(1) @binding(9) var t_j: texture_2d<f32>;
@group(1) @binding(10) var t_k: texture_2d<f32>;
@group(1) @binding(11) var t_l: texture_2d<f32>;
@group(1) @binding(12) var t_m: texture_2d<f32>;
@group(1) @binding(13) var t_n: texture_2d<f32>;
@group(1) @binding(14) var t_o: texture_2d<f32>;
@group(1) @binding(15) var t_p: texture_2d<f32>;

@group(2) @binding(0) var s_a: sampler;
@group(2) @binding(1) var s_b: sampler;
@group(2) @binding(2) var s_c: sampler;
@group(2) @binding(3) var s_d: sampler;
@group(2) @binding(4) var s_e: sampler;
@group(2) @binding(5) var s_f: sampler;
@group(2) @binding(6) var s_g: sampler;
@group(2) @binding(7) var s_h: sampler;
@group(2) @binding(8) var s_i: sampler;
@group(2) @binding(9) var s_j: sampler;
@group(2) @binding(10) var s_k: sampler;
@group(2) @binding(11) var s_l: sampler;
@group(2) @binding(12) var s_m: sampler;
@group(2) @binding(13) var s_n: sampler;
@group(2) @binding(14) var s_o: sampler;
@group(2) @binding(15) var s_p: sampler;

@vertex fn cover(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    return vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0);
}

// Row 0: the uniforms. Row 1: each texture through its sampler, right of its edge.
@fragment fn show(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let n = u32(at.x) + 16u * u32(at.y);
    switch n {
        case 0u: { return u_a; }
        case 1u: { return u_b; }
        case 2u: { return u_c; }
        case 3u: { return u_d; }
        case 4u: { return u_e; }
        case 5u: { return u_f; }
        case 6u: { return u_g; }
        case 7u: { return u_h; }
        case 8u: { return u_i; }
        case 9u: { return u_j; }
        case 10u: { return u_k; }
        case 11u: { return u_l; }
        default: {}
    }
    switch n - 16u {
        case 0u: { return textureSampleLevel(t_a, s_a, vec2f(1.25, 0.5), 0.0); }
        case 1u: { return textureSampleLevel(t_b, s_b, vec2f(1.25, 0.5), 0.0); }
        case 2u: { return textureSampleLevel(t_c, s_c, vec2f(1.25, 0.5), 0.0); }
        case 3u: { return textureSampleLevel(t_d, s_d, vec2f(1.25, 0.5), 0.0); }
        case 4u: { return textureSampleLevel(t_e, s_e, vec2f(1.25, 0.5), 0.0); }
        case 5u: { return textureSampleLevel(t_f, s_f, vec2f(1.25, 0.5), 0.0); }
        case 6u: { return textureSampleLevel(t_g, s_g, vec2f(1.25, 0.5), 0.0); }
        case 7u: { return textureSampleLevel(t_h, s_h, vec2f(1.25, 0.5), 0.0); }
        case 8u: { return textureSampleLevel(t_i, s_i, vec2f(1.25, 0.5), 0.0); }
        case 9u: { return textureSampleLevel(t_j, s_j, vec2f(1.25, 0.5), 0.0); }
        case 10u: { return textureSampleLevel(t_k, s_k, vec2f(1.25, 0.5), 0.0); }
        case 11u: { return textureSampleLevel(t_l, s_l, vec2f(1.25, 0.5), 0.0); }
        case 12u: { return textureSampleLevel(t_m, s_m, vec2f(1.25, 0.5), 0.0); }
        case 13u: { return textureSampleLevel(t_n, s_n, vec2f(1.25, 0.5), 0.0); }
        case 14u: { return textureSampleLevel(t_o, s_o, vec2f(1.25, 0.5), 0.0); }
        case 15u: { return textureSampleLevel(t_p, s_p, vec2f(1.25, 0.5), 0.0); }
        default: { return vec4f(); }
    }
}
