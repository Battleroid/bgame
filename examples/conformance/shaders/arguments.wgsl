// Writes what indirect draws and dispatches take, and what they draw.
@group(0) @binding(0) var<storage, read_write> words: array<u32>;
@group(0) @binding(1) var<storage, read_write> corners: array<vec4f>;

@compute @workgroup_size(1) fn write_words() {
    // Bytes 0: vertices, instances, first vertex, first instance.
    words[0] = 6u; words[1] = 1u; words[2] = 0u; words[3] = 0u;
    // Byte 16: indices, instances, first index, base vertex, first instance.
    words[4] = 6u; words[5] = 1u; words[6] = 18u; words[7] = 0u; words[8] = 0u;
    // Byte 36: groups.
    words[9] = 2u; words[10] = 1u; words[11] = 1u;
    // Byte 48: twelve indices of 32 bits, two rectangles. The draw takes the second, from the 18th word on.
    for (var i = 0u; i < 12u; i++) { words[12u + i] = i; }
}

// Corner and color of two rectangles, on the left and on the right half.
@compute @workgroup_size(12) fn write_corners(@builtin(global_invocation_id) id: vec3u) {
    let half = id.x / 6u;
    let n = id.x % 6u;
    let right = n == 1u || n == 2u || n == 4u;
    let up = n == 2u || n == 4u || n == 5u;
    corners[id.x * 2u] = vec4f(f32(half) - 1.0 + select(0.0, 1.0, right), select(-1.0, 1.0, up), 0.0, 1.0);
    corners[id.x * 2u + 1u] = select(vec4f(1.0, 0.0, 0.0, 1.0), vec4f(0.0, 1.0, 0.0, 1.0), half == 1u);
}
