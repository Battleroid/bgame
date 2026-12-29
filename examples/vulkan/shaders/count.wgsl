@group(0) @binding(0) var<storage, read_write> data: array<u32>;
@group(0) @binding(1) var<storage, read> more: array<u32>;

// data = data * 2 + more
@compute @workgroup_size(64) fn double_main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x < arrayLength(&data)) { data[id.x] = data[id.x] * 2 + more[id.x]; }
}
