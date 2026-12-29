// Something else for each of eight targets.
@vertex fn cover(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    return vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0);
}

struct Eight {
    @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f, @location(3) d: vec4f,
    @location(4) e: vec4f, @location(5) f: vec4f, @location(6) g: vec4f, @location(7) h: vec4f,
}
fn color(n: f32) -> vec4f { return vec4f(n / 8.0, 1.0 - n / 8.0, 0.25, 0.75); }
@fragment fn paint() -> Eight {
    return Eight(color(0.0), color(1.0), color(2.0), color(3.0), color(4.0), color(5.0), color(6.0), color(7.0));
}
