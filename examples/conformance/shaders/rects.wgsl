// Shapes from a vertex buffer. The corners come in clip space.
struct Seen { @builtin(position) at: vec4f, @location(0) color: vec4f }

@vertex fn place(@location(0) at: vec4f, @location(1) color: vec4f) -> Seen { return Seen(at, color); }

@fragment fn paint(seen: Seen) -> @location(0) vec4f { return seen.color; }

// What the card says about the pixel: its middle, its depth, and one over w.
@fragment fn show_place(seen: Seen) -> @location(0) vec4f { return seen.at; }

@fragment fn show_side(seen: Seen, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    return select(vec4f(1.0, 0.0, 0.0, 1.0), vec4f(0.0, 1.0, 0.0, 1.0), front);
}

// The same color to two targets.
struct Two { @location(0) first: vec4f, @location(1) second: vec4f }
@fragment fn paint_both(seen: Seen) -> Two { return Two(seen.color, seen.color); }
