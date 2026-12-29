// How a dispatch is cut into groups, and what invocations share.
@group(0) @binding(0) var<storage, read_write> all: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> sum: atomic<u32>;
var<workgroup> shared_sum: atomic<u32>;

// 3 by 2 by 2 groups of 4 by 2 by 1.
@compute @workgroup_size(4, 2, 1) fn number(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_id) here: vec3u, @builtin(workgroup_id) group: vec3u) {
    all[id.x + 12u * (id.y + 4u * id.z)] = vec4u(id.x + 100u * id.y + 10000u * id.z, here.x + 10u * here.y, group.x + 10u * group.y + 100u * group.z, 1u);
}

// Each group adds up its own, then adds that to the whole.
@compute @workgroup_size(8) fn add_up(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) here: u32) {
    atomicAdd(&shared_sum, id.x);
    workgroupBarrier();
    if (here == 0u) { atomicAdd(&sum, atomicLoad(&shared_sum)); }
}
