# Assets

Bytes in, data out: nothing in `pkg/bgame/src/assets/` opens a file, starts a task or touches the GPU. The game reads the file, hands in the bytes with limits, and gets the data or a typed failure that says what is wrong and where.

| File | What |
|---|---|
| `model.blood` | `Model`, `ModelError`, `ModelLimits`, names, `Extras` |
| `glb.blood`, `gltf.blood` | `Model.from_glb`; glTF's JSON as derived structs, and accessors |
| `pose.blood` | `Clip`, `Pose`, `PoseMask`, `ClipMap`, `WorldPose` |
| `mesh.blood`, `obj.blood` | `Mesh` and its vertex and index bytes; `Mesh.from_obj` |
| `picture.blood` | `Picture`: PNG and JPEG through Blood's `image`, mip chains, rows for upload |
| `shader.blood` | `ShaderMap`, `ShaderModule`: what `tools/shaders` built, for `Gpu.create_shader` (`docs/guide/shaders.md`) |
| `sound.blood`, `mixer.blood` | `Sound.from_wav`; `Voice` plays one into a stereo block |
| `font.blood`, `glyph.blood`, `kerning.blood`, `atlas.blood`, `text.blood` | letters from a TrueType file, as coverage and as lines of quads (`docs/guide/text.md`) |
| `config.blood`, `hotreload.blood` | settings as text, `Config.only` finds misspelled keys; which files changed |

## A figure, from the file to the GPU

```blood
let m = Model.from_glb(file, ModelLimits {})?
let pose = Pose.new(m)
let world = WorldPose.new(m)
// each frame, without allocating:
pose.set_rest(m)
walk.sample(walk.wrap(t), mut pose)
pose.blend(aiming, 0.4)
pose.bend(head, Quat.about(vec3(0.0, 1.0, 0.0), look))
world.follow(m, pose)
world.joint_matrices(skin, mut joints)      // then store_matrices(joints, mut bytes)
let hand = world.at(grip)                   // `grip` from m.find_node("Grip"), an empty in the file
```

- **Another model with the same names** takes the clip through `ClipMap.new(from, to)`, made once: `clip.sample_mapped(map, t, mut pose)`. Both skeletons need the same axes at rest. `map.covers(clip)` says whether anything is left out.
- **Joint matrices** go from the mesh as modeled into the model's space. glTF ignores the place of the node that has a skinned mesh, and so must the game.
- **Many pictures or models at once:** the core can't start tasks (Blood Bank refuses a downloaded package that so much as names `Tasks`), but decoding needs nothing except its bytes, so the game does it: `std.tasks.par_map_dynamic(jobs, 1) { j => … Picture.decode(j.packed(file), …) }`.

## What GLB files may have

| Read | Refused as `Unsupported` | Skipped |
|---|---|---|
| triangles, strips, fans (all become triangles) | points, lines | cameras, lights |
| every component type, normalized, interleaved, sparse | matrices that aren't floats | `_CUSTOM` attributes, a second set of colors |
| two sets of UVs, one set of colors, four joints for each vertex | a third set of UVs on a material, eight joints | |
| skins up to `limits.joints` (64, at most 256); a vertex without weights hangs on its first joint | morph targets | |
| step, linear and cubic keys | | channels without a node |
| PNG and JPEG inside the file | buffers and images outside of it, also as `data:` | |
| `KHR_mesh_quantization`, `KHR_materials_emissive_strength` | any other extension the file *requires* | extensions it only uses |

- **Nodes are put in a new order,** parents first, so that one pass over the list works out every place. Indices in a `ModelError` are the file's.
- **Names** may be there twice: `find_node` gives the first, and `ClipMap` leaves both out.
- **A pose, a clip and a model** fit together if their nodes have the same names and parents (`SkeletonId`). Otherwise the call traps.
- **A scale of 0** is accepted: that is how clips hide a part.
- **A mesh without normals** has none here either; glTF wants flat ones then.
- **An image used as color and as data** is two `ModelPicture`s, because the smaller sizes differ.

## Smaller sizes of a picture

- **`PictureFilter.ByKind`,** the default, is made for looking good: colors in linear light and weighed by alpha, directions with length 1, each size from the one before in full precision.
- **`PictureFilter.Plain`** gives what a renderer gets that makes them on the card with a 2 x 2 box: the mean, for `Color` in linear light, each size from the rounded bytes of the one before, a middle to the even byte. Use it to match such a renderer. Cards round a little differently, so expect a difference of 1 or 2.
- **Where a side is odd,** both weigh three pixels by how much of each is covered. A card that takes only two of them gives something else there.
- **`levels: .Some(n)`** makes the first `n` sizes, the full one counted. More than `PictureOptions.level_count` is `PictureError.LevelCount` in `decode`, and traps in `from_rgba`, where the size is known beforehand.

## Limits

Every count is checked against the bytes that are there or against a limit before memory is taken: `ModelLimits`, `PictureOptions`, `SoundLimits`, `ObjLimits`, `ShaderLimits`, `FontLimits`. The defaults suit files you made yourself. **Lower them for files from strangers,** because a small file may ask for much:

| A file of | takes | held by |
|---|---|---|
| 432 bytes, lists without a `bufferView` (glTF: all zeros), 4 million vertices | 444 MiB | `vertices`, `indices` |
| 300 KB, 99,990 empty materials | 108 MiB | `json_objects`, counted before the JSON is decoded |
| 8 MB, one long list of numbers | 32 MiB | `json_bytes` |

With `vertices: 2000` and the like, no mangled file took more than 38 KB. Names from a file never go into a hash table, so none can be made slow by its names.

## Our own, and Blood's

- **PNG and JPEG:** Blood's `image`.
- **WAV:** ours. `audio` turns mono into stereo, refuses more than two channels, sizes left at 0, a stray last byte and a missing filling byte, and says what is wrong only as text.
- **Mixing:** ours. `audio` makes music and has nothing that places a recorded sound in a room. The core doesn't depend on it.

## Tests

- `node pkg/bgame/src/assets/fixtures/make.mjs` writes `fixtures_tests.blood`: three small GLBs of our own, and the poses, matrices and smaller pictures they must give, worked out independently in double precision. `--glb FOLDER` also writes the files.
- Every reader has a test that mangles a good file. To look longer: `blood test -k mangled --fuzz 60s`, and `-k "any text"`.
- `shader_tests.blood` holds a JSON as the shader tool wrote it. After a change to what the tool writes, take a new one.
- `blood bench -k assets` measures.
