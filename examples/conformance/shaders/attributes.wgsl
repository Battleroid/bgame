// Every vertex format at once. Instance `n` fills column `n` of a target of 16 by 1 with what the `n`th attribute is here.
struct Seen {
    @builtin(position) at: vec4f,
    @location(0) @interpolate(flat) number: vec4f,
    @location(1) @interpolate(flat) whole: vec4u,
}

@vertex fn column(
    @builtin(vertex_index) vertex: u32,
    @builtin(instance_index) instance: u32,
    @location(0) f_one: vec4f, @location(1) f_two: vec4f, @location(2) f_three: vec4f, @location(3) f_four: vec4f,
    @location(4) h_two: vec4f, @location(5) h_four: vec4f,
    @location(6) u_one: vec4u, @location(7) u_four: vec4u, @location(8) s_four: vec4u, @location(9) b_four: vec4u,
    @location(10) n_two: vec4f, @location(11) n_four: vec4f, @location(12) i_four: vec4f,
) -> Seen {
    var number = vec4f();
    var whole = vec4u();
    switch instance {
        case 0u: { number = f_one; }
        case 1u: { number = f_two; }
        case 2u: { number = f_three; }
        case 3u: { number = f_four; }
        case 4u: { number = h_two; }
        case 5u: { number = h_four; }
        case 6u: { whole = u_one; }
        case 7u: { whole = u_four; }
        case 8u: { whole = s_four; }
        case 9u: { whole = b_four; }
        case 10u: { number = n_two; }
        case 11u: { number = n_four; }
        default: { number = i_four; }
    }
    // At half the height, where the pixels' middles are, the triangle is 0.9 wide: over this column's middle, not over the next.
    let x = f32(instance) + select(0.0, 1.2, vertex == 1u);
    let y = select(1.0, -3.0, vertex == 2u);
    return Seen(vec4f(x / 8.0 - 1.0, y, 0.0, 1.0), number, whole);
}

struct Told { @location(0) number: vec4f, @location(1) whole: vec4u }
@fragment fn tell(seen: Seen) -> Told { return Told(seen.number, seen.whole); }
