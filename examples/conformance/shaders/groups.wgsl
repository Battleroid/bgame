// Four groups with a color each. One pixel column shows one of them.
struct Tint { color: vec4f }
@group(0) @binding(0) var<uniform> first: Tint;
@group(1) @binding(3) var<uniform> second: Tint;
@group(1) @binding(7) var<uniform> second_too: Tint;
@group(2) @binding(1) var<storage, read> third: array<vec4f>;
@group(3) @binding(0) var<uniform> fourth: Tint;

struct Seen { @builtin(position) at: vec4f, @location(0) @interpolate(flat) from_vertex: vec4f }

// Column 0 shows what the vertex shader read, so `first` is seen by both.
@vertex fn cover(@builtin(vertex_index) vertex: u32) -> Seen {
    return Seen(vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0), first.color);
}

@fragment fn only_first(seen: Seen) -> @location(0) vec4f { return select(first.color, seen.from_vertex, seen.at.x < 1.0); }

@fragment fn all_of_them(seen: Seen) -> @location(0) vec4f {
    switch u32(seen.at.x) {
        case 0u: { return seen.from_vertex; }
        case 1u: { return first.color; }
        case 2u: { return second.color; }
        case 3u: { return second_too.color; }
        case 4u: { return third[0]; }
        case 5u: { return third[1]; }
        default: { return fourth.color; }
    }
}
