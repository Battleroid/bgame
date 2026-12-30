// What `calls.blood` calls: one short function for each call of D3D12 and DXGI. A structure that points to others is put
// together here, on the stack. Nothing is decided here and nothing is kept.
//
// A function that makes something gives NULL when that failed, and puts the reason into `hr`.
#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#define INITGUID
#include <windows.h>
#include <d3d12.h>
#include <d3d12sdklayers.h>
#include <dxgi1_6.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define MAKE(call) void* made = NULL; *hr = (call); return made

typedef ID3D12GraphicsCommandList List;

// --- Structures that Blood fills itself: `calls.blood` has them in the same order ---

_Static_assert(sizeof(D3D12_RESOURCE_BARRIER) == 32, "Barrier");
_Static_assert(offsetof(D3D12_RESOURCE_BARRIER, Transition.pResource) == 8 && offsetof(D3D12_RESOURCE_BARRIER, UAV.pResource) == 8, "Barrier.resource");
_Static_assert(offsetof(D3D12_RESOURCE_BARRIER, Transition.Subresource) == 16 && offsetof(D3D12_RESOURCE_BARRIER, Transition.StateBefore) == 20
    && offsetof(D3D12_RESOURCE_BARRIER, Transition.StateAfter) == 24, "Barrier.part, before, after");
_Static_assert(sizeof(D3D12_DESCRIPTOR_RANGE) == 20 && offsetof(D3D12_DESCRIPTOR_RANGE, RegisterSpace) == 12
    && offsetof(D3D12_DESCRIPTOR_RANGE, OffsetInDescriptorsFromTableStart) == 16, "Range");
_Static_assert(sizeof(D3D12_RENDER_TARGET_BLEND_DESC) == 40 && offsetof(D3D12_RENDER_TARGET_BLEND_DESC, SrcBlend) == 8
    && offsetof(D3D12_RENDER_TARGET_BLEND_DESC, LogicOp) == 32 && offsetof(D3D12_RENDER_TARGET_BLEND_DESC, RenderTargetWriteMask) == 36, "TargetState");
_Static_assert(sizeof(D3D12_SAMPLER_DESC) == 52 && offsetof(D3D12_SAMPLER_DESC, MipLODBias) == 16 && offsetof(D3D12_SAMPLER_DESC, ComparisonFunc) == 24
    && offsetof(D3D12_SAMPLER_DESC, MinLOD) == 44, "SamplerState");

typedef struct { uint32_t kind, shader_register, space, count, first; } Parameter;
typedef struct { uint32_t location, format, slot, offset, per_instance; } Element;
typedef struct {
    D3D12_RENDER_TARGET_BLEND_DESC targets[8];
    uint32_t formats[8];
    uint32_t target_count, depth_format, depth_test, depth_write, depth_compare, cull, front_ccw;
    int32_t bias;
    float bias_slope;
    uint32_t topology;
} Drawing;
_Static_assert(sizeof(Drawing) == 392, "Drawing");

// --- Everything ---

uint32_t bgame_d3d12_release(IUnknown* it) { return IUnknown_Release(it); }
void bgame_d3d12_put(uint8_t* mapped, uint64_t at, const uint8_t* from, size_t size) { memcpy(mapped + at, from, size); }
void bgame_d3d12_take(const uint8_t* mapped, uint64_t at, uint8_t* out, size_t size) { memcpy(out, mapped + at, size); }

// --- Opening ---

ID3D12Debug3* bgame_d3d12_debug(int32_t* hr) { MAKE(D3D12GetDebugInterface(&IID_ID3D12Debug3, &made)); }
void bgame_d3d12_debug_on(ID3D12Debug3* debug) { ID3D12Debug3_EnableDebugLayer(debug); }
void bgame_d3d12_debug_shaders(ID3D12Debug3* debug, uint32_t on) { ID3D12Debug3_SetEnableGPUBasedValidation(debug, on); }

IDXGIFactory6* bgame_d3d12_factory(uint32_t flags, int32_t* hr) { MAKE(CreateDXGIFactory2(flags, &IID_IDXGIFactory6, &made)); }
IDXGIAdapter1* bgame_d3d12_card(IDXGIFactory6* factory, uint32_t place, int32_t* hr) {
    MAKE(IDXGIFactory6_EnumAdapterByGpuPreference(factory, place, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE, &IID_IDXGIAdapter1, &made));
}
IDXGIAdapter1* bgame_d3d12_warp(IDXGIFactory6* factory, int32_t* hr) { MAKE(IDXGIFactory6_EnumWarpAdapter(factory, &IID_IDXGIAdapter1, &made)); }
int32_t bgame_d3d12_about(IDXGIAdapter1* adapter, uint32_t* flags, uint64_t* memory, uint64_t* shared) {
    DXGI_ADAPTER_DESC1 d = {0};
    HRESULT hr = IDXGIAdapter1_GetDesc1(adapter, &d);
    *flags = d.Flags;
    *memory = d.DedicatedVideoMemory;
    *shared = d.SharedSystemMemory;
    return hr;
}
uint32_t bgame_d3d12_can_tear(IDXGIFactory6* factory) {
    BOOL yes = FALSE;
    return SUCCEEDED(IDXGIFactory6_CheckFeatureSupport(factory, DXGI_FEATURE_PRESENT_ALLOW_TEARING, &yes, sizeof yes)) && yes;
}

ID3D12Device* bgame_d3d12_device(IDXGIAdapter1* adapter, int32_t* hr) {
    MAKE(D3D12CreateDevice((IUnknown*)adapter, D3D_FEATURE_LEVEL_11_0, &IID_ID3D12Device, &made));
}
uint32_t bgame_d3d12_shader_model(ID3D12Device* device, uint32_t most) {
    D3D12_FEATURE_DATA_SHADER_MODEL m = {most};
    return SUCCEEDED(ID3D12Device_CheckFeatureSupport(device, D3D12_FEATURE_SHADER_MODEL, &m, sizeof m)) ? (uint32_t)m.HighestShaderModel : 0;
}
int32_t bgame_d3d12_removed(ID3D12Device* device) { return ID3D12Device_GetDeviceRemovedReason(device); }
void bgame_d3d12_remove(ID3D12Device5* device) { ID3D12Device5_RemoveDevice(device); }
ID3D12Device5* bgame_d3d12_device5(ID3D12Device* device, int32_t* hr) { MAKE(ID3D12Device_QueryInterface(device, &IID_ID3D12Device5, &made)); }

// --- What the debug layer says ---

ID3D12InfoQueue* bgame_d3d12_notes(ID3D12Device* device, int32_t* hr) { MAKE(ID3D12Device_QueryInterface(device, &IID_ID3D12InfoQueue, &made)); }
int32_t bgame_d3d12_notes_leave_out(ID3D12InfoQueue* notes, const int32_t* ids, size_t count) {
    D3D12_MESSAGE_SEVERITY news = D3D12_MESSAGE_SEVERITY_INFO;
    D3D12_INFO_QUEUE_FILTER f = {.DenyList = {.NumSeverities = 1, .pSeverityList = &news, .NumIDs = (UINT)count, .pIDList = (D3D12_MESSAGE_ID*)ids}};
    return ID3D12InfoQueue_AddStorageFilterEntries(notes, &f);
}
uint64_t bgame_d3d12_notes_count(ID3D12InfoQueue* notes) { return ID3D12InfoQueue_GetNumStoredMessages(notes); }
uint64_t bgame_d3d12_note(ID3D12InfoQueue* notes, uint64_t place, uint8_t* out, size_t room) {
    _Alignas(16) uint8_t space[8192];
    D3D12_MESSAGE* m = (D3D12_MESSAGE*)space;
    SIZE_T size = sizeof space;
    if (FAILED(ID3D12InfoQueue_GetMessage(notes, place, m, &size)) || m->DescriptionByteLength == 0) return 0;
    size_t length = min(m->DescriptionByteLength - 1, room);
    memcpy(out, m->pDescription, length);
    return length;
}
void bgame_d3d12_notes_clear(ID3D12InfoQueue* notes) { ID3D12InfoQueue_ClearStoredMessages(notes); }

// --- The queue ---

ID3D12CommandQueue* bgame_d3d12_queue(ID3D12Device* device, int32_t* hr) {
    D3D12_COMMAND_QUEUE_DESC d = {.Type = D3D12_COMMAND_LIST_TYPE_DIRECT};
    MAKE(ID3D12Device_CreateCommandQueue(device, &d, &IID_ID3D12CommandQueue, &made));
}
int32_t bgame_d3d12_frequency(ID3D12CommandQueue* queue, uint64_t* ticks) { return ID3D12CommandQueue_GetTimestampFrequency(queue, ticks); }
void bgame_d3d12_execute(ID3D12CommandQueue* queue, List* list) {
    ID3D12CommandList* lists[] = {(ID3D12CommandList*)list};
    ID3D12CommandQueue_ExecuteCommandLists(queue, 1, lists);
}
int32_t bgame_d3d12_signal(ID3D12CommandQueue* queue, ID3D12Fence* fence, uint64_t value) { return ID3D12CommandQueue_Signal(queue, fence, value); }

ID3D12Fence* bgame_d3d12_fence(ID3D12Device* device, int32_t* hr) {
    MAKE(ID3D12Device_CreateFence(device, 0, D3D12_FENCE_FLAG_NONE, &IID_ID3D12Fence, &made));
}
int32_t bgame_d3d12_fence_set(ID3D12Fence* fence, uint64_t value) { return ID3D12Fence_Signal(fence, value); }
int32_t bgame_d3d12_queue_wait(ID3D12CommandQueue* queue, ID3D12Fence* fence, uint64_t value) { return ID3D12CommandQueue_Wait(queue, fence, value); }
uint64_t bgame_d3d12_fence_value(ID3D12Fence* fence) { return ID3D12Fence_GetCompletedValue(fence); }
// Without an event the call itself waits.
int32_t bgame_d3d12_fence_wait(ID3D12Fence* fence, uint64_t value) { return ID3D12Fence_SetEventOnCompletion(fence, value, NULL); }

ID3D12CommandAllocator* bgame_d3d12_allocator(ID3D12Device* device, int32_t* hr) {
    MAKE(ID3D12Device_CreateCommandAllocator(device, D3D12_COMMAND_LIST_TYPE_DIRECT, &IID_ID3D12CommandAllocator, &made));
}
int32_t bgame_d3d12_allocator_reset(ID3D12CommandAllocator* allocator) { return ID3D12CommandAllocator_Reset(allocator); }
// It is open when it is new.
List* bgame_d3d12_list(ID3D12Device* device, ID3D12CommandAllocator* allocator, int32_t* hr) {
    MAKE(ID3D12Device_CreateCommandList(device, 0, D3D12_COMMAND_LIST_TYPE_DIRECT, allocator, NULL, &IID_ID3D12GraphicsCommandList, &made));
}
int32_t bgame_d3d12_list_reset(List* list, ID3D12CommandAllocator* allocator) { return ID3D12GraphicsCommandList_Reset(list, allocator, NULL); }
int32_t bgame_d3d12_list_close(List* list) { return ID3D12GraphicsCommandList_Close(list); }

// --- Memory ---

#define BUFFER(size, how) (D3D12_RESOURCE_DESC){.Dimension = D3D12_RESOURCE_DIMENSION_BUFFER, .Width = size, .Height = 1, .DepthOrArraySize = 1, .MipLevels = 1, \
    .SampleDesc = {1, 0}, .Layout = D3D12_TEXTURE_LAYOUT_ROW_MAJOR, .Flags = how}
ID3D12Resource* bgame_d3d12_buffer(ID3D12Device* device, uint32_t heap, uint64_t size, uint32_t flags, uint32_t state, int32_t* hr) {
    D3D12_HEAP_PROPERTIES h = {.Type = heap, .CreationNodeMask = 1, .VisibleNodeMask = 1};
    MAKE(ID3D12Device_CreateCommittedResource(device, &h, D3D12_HEAP_FLAG_NONE, &BUFFER(size, flags), state, NULL, &IID_ID3D12Resource, &made));
}
// For buffers only. D3D12 promises zeros in it, and WARP doesn't keep that.
ID3D12Heap* bgame_d3d12_space(ID3D12Device* device, uint64_t size, int32_t* hr) {
    D3D12_HEAP_DESC h = {.SizeInBytes = size, .Properties = {.Type = D3D12_HEAP_TYPE_DEFAULT, .CreationNodeMask = 1, .VisibleNodeMask = 1}, .Flags = D3D12_HEAP_FLAG_ALLOW_ONLY_BUFFERS};
    MAKE(ID3D12Device_CreateHeap(device, &h, &IID_ID3D12Heap, &made));
}
ID3D12Resource* bgame_d3d12_placed(ID3D12Device* device, ID3D12Heap* space, uint64_t at, uint64_t size, uint32_t flags, uint32_t state, int32_t* hr) {
    MAKE(ID3D12Device_CreatePlacedResource(device, space, at, &BUFFER(size, flags), state, NULL, &IID_ID3D12Resource, &made));
}
// `clear_format` 0: it is never cleared. The color it is cleared to is 0.
ID3D12Resource* bgame_d3d12_texture(ID3D12Device* device, uint32_t width, uint32_t height, uint32_t layers, uint32_t mips, uint32_t format, uint32_t flags,
    uint32_t clear_format, float clear_depth, int32_t* hr) {
    D3D12_HEAP_PROPERTIES h = {.Type = D3D12_HEAP_TYPE_DEFAULT, .CreationNodeMask = 1, .VisibleNodeMask = 1};
    D3D12_RESOURCE_DESC d = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = width, .Height = height, .DepthOrArraySize = (UINT16)layers,
        .MipLevels = (UINT16)mips, .Format = format, .SampleDesc = {1, 0}, .Flags = flags};
    D3D12_CLEAR_VALUE clear = {.Format = clear_format};
    if (flags & D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL) clear.DepthStencil.Depth = clear_depth;
    MAKE(ID3D12Device_CreateCommittedResource(device, &h, D3D12_HEAP_FLAG_NONE, &d, D3D12_RESOURCE_STATE_COMMON, clear_format ? &clear : NULL, &IID_ID3D12Resource, &made));
}
uint64_t bgame_d3d12_address(ID3D12Resource* buffer) { return ID3D12Resource_GetGPUVirtualAddress(buffer); }
// It stays mapped until it is released. `reads` 0: the program only writes to it.
void* bgame_d3d12_map(ID3D12Resource* buffer, uint32_t reads, int32_t* hr) {
    D3D12_RANGE none = {0, 0};
    MAKE(ID3D12Resource_Map(buffer, 0, reads ? NULL : &none, &made));
}

// --- Descriptors ---

ID3D12DescriptorHeap* bgame_d3d12_heap(ID3D12Device* device, uint32_t type, uint32_t count, uint32_t visible, int32_t* hr) {
    D3D12_DESCRIPTOR_HEAP_DESC d = {.Type = type, .NumDescriptors = count, .Flags = visible};
    MAKE(ID3D12Device_CreateDescriptorHeap(device, &d, &IID_ID3D12DescriptorHeap, &made));
}
uint64_t bgame_d3d12_heap_cpu(ID3D12DescriptorHeap* heap) {
    D3D12_CPU_DESCRIPTOR_HANDLE h;
    ID3D12DescriptorHeap_GetCPUDescriptorHandleForHeapStart(heap, &h);
    return h.ptr;
}
uint64_t bgame_d3d12_heap_gpu(ID3D12DescriptorHeap* heap) {
    D3D12_GPU_DESCRIPTOR_HANDLE h;
    ID3D12DescriptorHeap_GetGPUDescriptorHandleForHeapStart(heap, &h);
    return h.ptr;
}
uint32_t bgame_d3d12_heap_step(ID3D12Device* device, uint32_t type) { return ID3D12Device_GetDescriptorHandleIncrementSize(device, type); }
void bgame_d3d12_copy_descriptors(ID3D12Device* device, uint32_t count, uint64_t to, uint64_t from, uint32_t type) {
    ID3D12Device_CopyDescriptorsSimple(device, count, (D3D12_CPU_DESCRIPTOR_HANDLE){to}, (D3D12_CPU_DESCRIPTOR_HANDLE){from}, type);
}

void bgame_d3d12_view_constants(ID3D12Device* device, uint64_t address, uint32_t size, uint64_t at) {
    D3D12_CONSTANT_BUFFER_VIEW_DESC d = {address, size};
    ID3D12Device_CreateConstantBufferView(device, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
// Buffers are bound raw: `first` and `count` are words.
void bgame_d3d12_view_read(ID3D12Device* device, ID3D12Resource* buffer, uint64_t first, uint32_t count, uint64_t at) {
    D3D12_SHADER_RESOURCE_VIEW_DESC d = {.Format = DXGI_FORMAT_R32_TYPELESS, .ViewDimension = D3D12_SRV_DIMENSION_BUFFER,
        .Shader4ComponentMapping = D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING, .Buffer = {.FirstElement = first, .NumElements = count, .Flags = D3D12_BUFFER_SRV_FLAG_RAW}};
    ID3D12Device_CreateShaderResourceView(device, buffer, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_write(ID3D12Device* device, ID3D12Resource* buffer, uint64_t first, uint32_t count, uint64_t at) {
    D3D12_UNORDERED_ACCESS_VIEW_DESC d = {.Format = DXGI_FORMAT_R32_TYPELESS, .ViewDimension = D3D12_UAV_DIMENSION_BUFFER,
        .Buffer = {.FirstElement = first, .NumElements = count, .Flags = D3D12_BUFFER_UAV_FLAG_RAW}};
    ID3D12Device_CreateUnorderedAccessView(device, buffer, NULL, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_flat(ID3D12Device* device, ID3D12Resource* texture, uint32_t format, uint32_t mip, uint32_t mips, uint64_t at) {
    D3D12_SHADER_RESOURCE_VIEW_DESC d = {.Format = format, .ViewDimension = D3D12_SRV_DIMENSION_TEXTURE2D,
        .Shader4ComponentMapping = D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING, .Texture2D = {.MostDetailedMip = mip, .MipLevels = mips}};
    ID3D12Device_CreateShaderResourceView(device, texture, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_layers(ID3D12Device* device, ID3D12Resource* texture, uint32_t format, uint32_t mip, uint32_t mips, uint32_t layer, uint32_t layers, uint64_t at) {
    D3D12_SHADER_RESOURCE_VIEW_DESC d = {.Format = format, .ViewDimension = D3D12_SRV_DIMENSION_TEXTURE2DARRAY,
        .Shader4ComponentMapping = D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING,
        .Texture2DArray = {.MostDetailedMip = mip, .MipLevels = mips, .FirstArraySlice = layer, .ArraySize = layers}};
    ID3D12Device_CreateShaderResourceView(device, texture, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_store_flat(ID3D12Device* device, ID3D12Resource* texture, uint32_t format, uint32_t mip, uint64_t at) {
    D3D12_UNORDERED_ACCESS_VIEW_DESC d = {.Format = format, .ViewDimension = D3D12_UAV_DIMENSION_TEXTURE2D, .Texture2D = {.MipSlice = mip}};
    ID3D12Device_CreateUnorderedAccessView(device, texture, NULL, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_store_layers(ID3D12Device* device, ID3D12Resource* texture, uint32_t format, uint32_t mip, uint32_t layer, uint32_t layers, uint64_t at) {
    D3D12_UNORDERED_ACCESS_VIEW_DESC d = {.Format = format, .ViewDimension = D3D12_UAV_DIMENSION_TEXTURE2DARRAY,
        .Texture2DArray = {.MipSlice = mip, .FirstArraySlice = layer, .ArraySize = layers}};
    ID3D12Device_CreateUnorderedAccessView(device, texture, NULL, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_color(ID3D12Device* device, ID3D12Resource* texture, uint32_t format, uint32_t mip, uint32_t layer, uint64_t at) {
    D3D12_RENDER_TARGET_VIEW_DESC d = {.Format = format, .ViewDimension = D3D12_RTV_DIMENSION_TEXTURE2DARRAY,
        .Texture2DArray = {.MipSlice = mip, .FirstArraySlice = layer, .ArraySize = 1}};
    ID3D12Device_CreateRenderTargetView(device, texture, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_depth(ID3D12Device* device, ID3D12Resource* texture, uint32_t mip, uint32_t layer, uint32_t flags, uint64_t at) {
    D3D12_DEPTH_STENCIL_VIEW_DESC d = {.Format = DXGI_FORMAT_D32_FLOAT, .ViewDimension = D3D12_DSV_DIMENSION_TEXTURE2DARRAY, .Flags = flags,
        .Texture2DArray = {.MipSlice = mip, .FirstArraySlice = layer, .ArraySize = 1}};
    ID3D12Device_CreateDepthStencilView(device, texture, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_view_sampler(ID3D12Device* device, const D3D12_SAMPLER_DESC* desc, uint64_t at) {
    ID3D12Device_CreateSampler(device, desc, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}

// --- Pipelines ---

// At most 64 in `list`.
ID3DBlob* bgame_d3d12_layout_bytes(const Parameter* list, size_t count, const D3D12_DESCRIPTOR_RANGE* ranges, size_t range_count, uint32_t flags, int32_t* hr) {
    (void)range_count;
    D3D12_ROOT_PARAMETER p[64] = {0};
    for (size_t i = 0; i < count; i++) {
        p[i].ParameterType = list[i].kind;
        if (list[i].kind == D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE) p[i].DescriptorTable = (D3D12_ROOT_DESCRIPTOR_TABLE){list[i].count, ranges + list[i].first};
        else if (list[i].kind == D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS) p[i].Constants = (D3D12_ROOT_CONSTANTS){list[i].shader_register, list[i].space, list[i].count};
        else p[i].Descriptor = (D3D12_ROOT_DESCRIPTOR){list[i].shader_register, list[i].space};
    }
    D3D12_ROOT_SIGNATURE_DESC d = {(UINT)count, p, 0, NULL, flags};
    ID3DBlob* made = NULL;
    *hr = D3D12SerializeRootSignature(&d, D3D_ROOT_SIGNATURE_VERSION_1_0, &made, NULL);
    return made;
}
ID3D12RootSignature* bgame_d3d12_layout(ID3D12Device* device, ID3DBlob* bytes, int32_t* hr) {
    MAKE(ID3D12Device_CreateRootSignature(device, 0, ID3D10Blob_GetBufferPointer(bytes), ID3D10Blob_GetBufferSize(bytes), &IID_ID3D12RootSignature, &made));
}
// At most 16 in `elements`.
ID3D12PipelineState* bgame_d3d12_drawing(ID3D12Device* device, ID3D12RootSignature* layout, const uint8_t* vertex, size_t vertex_size, const uint8_t* fragment,
    size_t fragment_size, const Element* elements, size_t element_count, const Drawing* w, int32_t* hr) {
    D3D12_INPUT_ELEMENT_DESC in[16];
    for (size_t i = 0; i < element_count; i++) {
        const Element* e = elements + i;
        in[i] = (D3D12_INPUT_ELEMENT_DESC){"LOC", e->location, e->format, e->slot, e->offset,
            e->per_instance ? D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA : D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA, e->per_instance};
    }
    D3D12_GRAPHICS_PIPELINE_STATE_DESC d = {
        .pRootSignature = layout,
        .VS = {vertex, vertex_size},
        .PS = {fragment_size ? fragment : NULL, fragment_size},
        .BlendState = {.IndependentBlendEnable = TRUE},
        .SampleMask = UINT_MAX,
        .RasterizerState = {.FillMode = D3D12_FILL_MODE_SOLID, .CullMode = w->cull, .FrontCounterClockwise = w->front_ccw, .DepthBias = w->bias,
            .SlopeScaledDepthBias = w->bias_slope, .DepthClipEnable = TRUE},
        .DepthStencilState = {.DepthEnable = w->depth_test, .DepthWriteMask = w->depth_write, .DepthFunc = w->depth_compare},
        .InputLayout = {in, (UINT)element_count},
        .PrimitiveTopologyType = w->topology,
        .NumRenderTargets = w->target_count,
        .DSVFormat = w->depth_format,
        .SampleDesc = {1, 0},
    };
    memcpy(d.BlendState.RenderTarget, w->targets, sizeof w->targets);
    for (int i = 0; i < 8; i++) d.RTVFormats[i] = w->formats[i];
    MAKE(ID3D12Device_CreateGraphicsPipelineState(device, &d, &IID_ID3D12PipelineState, &made));
}
ID3D12PipelineState* bgame_d3d12_computing(ID3D12Device* device, ID3D12RootSignature* layout, const uint8_t* code, size_t size, int32_t* hr) {
    D3D12_COMPUTE_PIPELINE_STATE_DESC d = {.pRootSignature = layout, .CS = {code, size}};
    MAKE(ID3D12Device_CreateComputePipelineState(device, &d, &IID_ID3D12PipelineState, &made));
}
ID3D12CommandSignature* bgame_d3d12_indirect(ID3D12Device* device, uint32_t type, uint32_t size, int32_t* hr) {
    D3D12_INDIRECT_ARGUMENT_DESC a = {.Type = type};
    D3D12_COMMAND_SIGNATURE_DESC d = {.ByteStride = size, .NumArgumentDescs = 1, .pArgumentDescs = &a};
    MAKE(ID3D12Device_CreateCommandSignature(device, &d, NULL, &IID_ID3D12CommandSignature, &made));
}
ID3D12QueryHeap* bgame_d3d12_times(ID3D12Device* device, uint32_t count, int32_t* hr) {
    D3D12_QUERY_HEAP_DESC d = {.Type = D3D12_QUERY_HEAP_TYPE_TIMESTAMP, .Count = count};
    MAKE(ID3D12Device_CreateQueryHeap(device, &d, &IID_ID3D12QueryHeap, &made));
}

// --- What rays meet ---

typedef struct { uint64_t corners, stride, indices; uint32_t corner_count, index_count, index_format, unused; } RayGeometry;
_Static_assert(sizeof(RayGeometry) == 40, "RayGeometry");
_Static_assert(sizeof(D3D12_RAYTRACING_INSTANCE_DESC) == 64 && offsetof(D3D12_RAYTRACING_INSTANCE_DESC, AccelerationStructure) == 56, "place_words");
#define TRIANGLES(g) &(D3D12_RAYTRACING_GEOMETRY_DESC){.Type = D3D12_RAYTRACING_GEOMETRY_TYPE_TRIANGLES, .Flags = D3D12_RAYTRACING_GEOMETRY_FLAG_OPAQUE, .Triangles = { \
    .IndexFormat = (g).index_format, .VertexFormat = DXGI_FORMAT_R32G32B32_FLOAT, .IndexCount = (g).index_count, .VertexCount = (g).corner_count, .IndexBuffer = (g).indices, .VertexBuffer = {(g).corners, (g).stride}}}
#define MESH(g, how) (D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_INPUTS){.Type = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL, .Flags = how, .NumDescs = 1, \
    .DescsLayout = D3D12_ELEMENTS_LAYOUT_ARRAY, .pGeometryDescs = TRIANGLES(g)}
#define SCENE(places, count, how) (D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_INPUTS){.Type = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL, .Flags = how, .NumDescs = count, \
    .DescsLayout = D3D12_ELEMENTS_LAYOUT_ARRAY, .InstanceDescs = places}

uint32_t bgame_d3d12_ray_tier(ID3D12Device* device) {
    D3D12_FEATURE_DATA_D3D12_OPTIONS5 o = {0};
    return SUCCEEDED(ID3D12Device_CheckFeatureSupport(device, D3D12_FEATURE_D3D12_OPTIONS5, &o, sizeof o)) ? (uint32_t)o.RaytracingTier : 0;
}
ID3D12GraphicsCommandList4* bgame_d3d12_commands4(List* list, int32_t* hr) { MAKE(ID3D12GraphicsCommandList_QueryInterface(list, &IID_ID3D12GraphicsCommandList4, &made)); }
// D3D12 only looks whether an address is 0 here.
void bgame_d3d12_ray_mesh_size(ID3D12Device5* device, uint32_t corners, uint32_t indices, uint32_t format, uint32_t flags, uint64_t* result, uint64_t* build, uint64_t* refit) {
    RayGeometry g = {.corners = 256, .stride = 12, .indices = format ? 256 : 0, .corner_count = format ? corners : indices, .index_count = format ? indices : 0, .index_format = format};
    D3D12_RAYTRACING_ACCELERATION_STRUCTURE_PREBUILD_INFO i = {0};
    ID3D12Device5_GetRaytracingAccelerationStructurePrebuildInfo(device, &MESH(g, flags), &i);
    *result = i.ResultDataMaxSizeInBytes; *build = i.ScratchDataSizeInBytes; *refit = i.UpdateScratchDataSizeInBytes;
}
void bgame_d3d12_ray_scene_size(ID3D12Device5* device, uint32_t instances, uint32_t flags, uint64_t* result, uint64_t* build, uint64_t* refit) {
    D3D12_RAYTRACING_ACCELERATION_STRUCTURE_PREBUILD_INFO i = {0};
    ID3D12Device5_GetRaytracingAccelerationStructurePrebuildInfo(device, &SCENE(256, instances, flags), &i);
    *result = i.ResultDataMaxSizeInBytes; *build = i.ScratchDataSizeInBytes; *refit = i.UpdateScratchDataSizeInBytes;
}
void bgame_d3d12_view_rays(ID3D12Device* device, uint64_t scene, uint64_t at) {
    D3D12_SHADER_RESOURCE_VIEW_DESC d = {.ViewDimension = D3D12_SRV_DIMENSION_RAYTRACING_ACCELERATION_STRUCTURE,
        .Shader4ComponentMapping = D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING, .RaytracingAccelerationStructure = {scene}};
    ID3D12Device_CreateShaderResourceView(device, NULL, &d, (D3D12_CPU_DESCRIPTOR_HANDLE){at});
}
// `from` is what a refit begins with, and otherwise 0.
void bgame_d3d12_build_ray_mesh(ID3D12GraphicsCommandList4* list, const RayGeometry* geometry, uint32_t flags, uint64_t to, uint64_t from, uint64_t work) {
    D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_DESC d = {to, MESH(*geometry, flags), from, work};
    ID3D12GraphicsCommandList4_BuildRaytracingAccelerationStructure(list, &d, 0, NULL);
}
void bgame_d3d12_build_ray_scene(ID3D12GraphicsCommandList4* list, uint64_t places, uint32_t count, uint32_t flags, uint64_t to, uint64_t work) {
    D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_DESC d = {to, SCENE(places, count, flags), 0, work};
    ID3D12GraphicsCommandList4_BuildRaytracingAccelerationStructure(list, &d, 0, NULL);
}

// --- Commands ---

void bgame_d3d12_barriers(List* list, const D3D12_RESOURCE_BARRIER* all, size_t count) { ID3D12GraphicsCommandList_ResourceBarrier(list, (UINT)count, all); }
void bgame_d3d12_set_heaps(List* list, ID3D12DescriptorHeap* views, ID3D12DescriptorHeap* samplers) {
    ID3D12DescriptorHeap* heaps[] = {views, samplers};
    ID3D12GraphicsCommandList_SetDescriptorHeaps(list, 2, heaps);
}
void bgame_d3d12_copy_buffer(List* list, ID3D12Resource* to, uint64_t to_at, ID3D12Resource* from, uint64_t from_at, uint64_t size) {
    ID3D12GraphicsCommandList_CopyBufferRegion(list, to, to_at, from, from_at, size);
}
static D3D12_TEXTURE_COPY_LOCATION part(ID3D12Resource* texture, uint32_t place) {
    return (D3D12_TEXTURE_COPY_LOCATION){.pResource = texture, .Type = D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX, .SubresourceIndex = place};
}
static D3D12_TEXTURE_COPY_LOCATION rows(ID3D12Resource* buffer, uint64_t at, uint32_t pitch, uint32_t format, uint32_t width, uint32_t height) {
    return (D3D12_TEXTURE_COPY_LOCATION){.pResource = buffer, .Type = D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT,
        .PlacedFootprint = {.Offset = at, .Footprint = {.Format = format, .Width = width, .Height = height, .Depth = 1, .RowPitch = pitch}}};
}
void bgame_d3d12_copy_texture(List* list, ID3D12Resource* to, uint32_t to_part, uint32_t to_x, uint32_t to_y, ID3D12Resource* from, uint32_t from_part, uint32_t x,
    uint32_t y, uint32_t width, uint32_t height) {
    D3D12_TEXTURE_COPY_LOCATION t = part(to, to_part), f = part(from, from_part);
    D3D12_BOX box = {x, y, 0, x + width, y + height, 1};
    ID3D12GraphicsCommandList_CopyTextureRegion(list, &t, to_x, to_y, 0, &f, &box);
}
void bgame_d3d12_copy_rows_in(List* list, ID3D12Resource* to, uint32_t to_part, uint32_t x, uint32_t y, ID3D12Resource* from, uint64_t at, uint32_t pitch,
    uint32_t format, uint32_t width, uint32_t height) {
    D3D12_TEXTURE_COPY_LOCATION t = part(to, to_part), f = rows(from, at, pitch, format, width, height);
    ID3D12GraphicsCommandList_CopyTextureRegion(list, &t, x, y, 0, &f, NULL);
}
void bgame_d3d12_copy_rows_out(List* list, ID3D12Resource* to, uint64_t at, uint32_t pitch, uint32_t format, ID3D12Resource* from, uint32_t from_part, uint32_t x,
    uint32_t y, uint32_t width, uint32_t height) {
    D3D12_TEXTURE_COPY_LOCATION t = rows(to, at, pitch, format, width, height), f = part(from, from_part);
    D3D12_BOX box = {x, y, 0, x + width, y + height, 1};
    ID3D12GraphicsCommandList_CopyTextureRegion(list, &t, 0, 0, 0, &f, &box);
}

void bgame_d3d12_set_targets(List* list, uint32_t count, uint64_t colors, uint64_t depth) {
    ID3D12GraphicsCommandList_OMSetRenderTargets(list, count, (const D3D12_CPU_DESCRIPTOR_HANDLE*)&colors, TRUE,
        depth ? (const D3D12_CPU_DESCRIPTOR_HANDLE*)&depth : NULL);
}
void bgame_d3d12_clear_color(List* list, uint64_t view, float r, float g, float b, float a) {
    ID3D12GraphicsCommandList_ClearRenderTargetView(list, (D3D12_CPU_DESCRIPTOR_HANDLE){view}, ((const float[]){r, g, b, a}), 0, NULL);
}
void bgame_d3d12_clear_depth(List* list, uint64_t view, float depth) {
    ID3D12GraphicsCommandList_ClearDepthStencilView(list, (D3D12_CPU_DESCRIPTOR_HANDLE){view}, D3D12_CLEAR_FLAG_DEPTH, depth, 0, 0, NULL);
}
void bgame_d3d12_discard(List* list, ID3D12Resource* texture, uint32_t place) {
    D3D12_DISCARD_REGION region = {0, NULL, place, 1};
    ID3D12GraphicsCommandList_DiscardResource(list, texture, &region);
}
void bgame_d3d12_set_viewport(List* list, float x, float y, float width, float height) {
    D3D12_VIEWPORT v = {x, y, width, height, 0.0f, 1.0f};
    ID3D12GraphicsCommandList_RSSetViewports(list, 1, &v);
}
void bgame_d3d12_set_scissor(List* list, uint32_t x, uint32_t y, uint32_t width, uint32_t height) {
    D3D12_RECT r = {(LONG)x, (LONG)y, (LONG)(x + width), (LONG)(y + height)};
    ID3D12GraphicsCommandList_RSSetScissorRects(list, 1, &r);
}

void bgame_d3d12_set_pipeline(List* list, ID3D12PipelineState* pipeline) { ID3D12GraphicsCommandList_SetPipelineState(list, pipeline); }
void bgame_d3d12_set_topology(List* list, uint32_t topology) { ID3D12GraphicsCommandList_IASetPrimitiveTopology(list, topology); }
void bgame_d3d12_set_vertices(List* list, uint32_t slot, uint64_t address, uint32_t size, uint32_t stride) {
    D3D12_VERTEX_BUFFER_VIEW v = {address, size, stride};
    ID3D12GraphicsCommandList_IASetVertexBuffers(list, slot, 1, &v);
}
void bgame_d3d12_set_indices(List* list, uint64_t address, uint32_t size, uint32_t format) {
    D3D12_INDEX_BUFFER_VIEW v = {address, size, format};
    ID3D12GraphicsCommandList_IASetIndexBuffer(list, &v);
}

void bgame_d3d12_draw_layout(List* list, ID3D12RootSignature* layout) { ID3D12GraphicsCommandList_SetGraphicsRootSignature(list, layout); }
void bgame_d3d12_draw_table(List* list, uint32_t place, uint64_t at) {
    ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(list, place, (D3D12_GPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_draw_constants(List* list, uint32_t place, uint64_t address) { ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(list, place, address); }
void bgame_d3d12_draw_first(List* list, uint32_t place, uint32_t vertex, uint32_t instance) {
    ID3D12GraphicsCommandList_SetGraphicsRoot32BitConstants(list, place, 2, ((const uint32_t[]){vertex, instance}), 0);
}
void bgame_d3d12_draw(List* list, uint32_t vertices, uint32_t instances, uint32_t first_vertex, uint32_t first_instance) {
    ID3D12GraphicsCommandList_DrawInstanced(list, vertices, instances, first_vertex, first_instance);
}
void bgame_d3d12_draw_indexed(List* list, uint32_t indices, uint32_t instances, uint32_t first_index, int32_t base_vertex, uint32_t first_instance) {
    ID3D12GraphicsCommandList_DrawIndexedInstanced(list, indices, instances, first_index, base_vertex, first_instance);
}

void bgame_d3d12_compute_layout(List* list, ID3D12RootSignature* layout) { ID3D12GraphicsCommandList_SetComputeRootSignature(list, layout); }
void bgame_d3d12_compute_table(List* list, uint32_t place, uint64_t at) {
    ID3D12GraphicsCommandList_SetComputeRootDescriptorTable(list, place, (D3D12_GPU_DESCRIPTOR_HANDLE){at});
}
void bgame_d3d12_compute_constants(List* list, uint32_t place, uint64_t address) { ID3D12GraphicsCommandList_SetComputeRootConstantBufferView(list, place, address); }
void bgame_d3d12_dispatch(List* list, uint32_t x, uint32_t y, uint32_t z) { ID3D12GraphicsCommandList_Dispatch(list, x, y, z); }
void bgame_d3d12_run_indirect(List* list, ID3D12CommandSignature* what, ID3D12Resource* arguments, uint64_t at) {
    ID3D12GraphicsCommandList_ExecuteIndirect(list, what, 1, arguments, at, NULL, 0);
}

void bgame_d3d12_stamp(List* list, ID3D12QueryHeap* times, uint32_t place) { ID3D12GraphicsCommandList_EndQuery(list, times, D3D12_QUERY_TYPE_TIMESTAMP, place); }
void bgame_d3d12_stamps_out(List* list, ID3D12QueryHeap* times, uint32_t first, uint32_t count, ID3D12Resource* to, uint64_t at) {
    ID3D12GraphicsCommandList_ResolveQueryData(list, times, D3D12_QUERY_TYPE_TIMESTAMP, first, count, to, at);
}

// --- The window ---

IDXGISwapChain1* bgame_d3d12_chain(IDXGIFactory6* factory, ID3D12CommandQueue* queue, HWND window, uint32_t width, uint32_t height, uint32_t format, uint32_t count,
    uint32_t flags, int32_t* hr) {
    DXGI_SWAP_CHAIN_DESC1 d = {.Width = width, .Height = height, .Format = format, .SampleDesc = {1, 0}, .BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT,
        .BufferCount = count, .SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD, .AlphaMode = DXGI_ALPHA_MODE_IGNORE, .Flags = flags};
    IDXGISwapChain1* made = NULL;
    *hr = IDXGIFactory6_CreateSwapChainForHwnd(factory, (IUnknown*)queue, window, &d, NULL, NULL, &made);
    return made;
}
IDXGISwapChain3* bgame_d3d12_chain3(IDXGISwapChain1* chain, int32_t* hr) { MAKE(IDXGISwapChain1_QueryInterface(chain, &IID_IDXGISwapChain3, &made)); }
// Alt+Enter is for the window's owner to handle, not for DXGI.
int32_t bgame_d3d12_leave_keys(IDXGIFactory6* factory, HWND window) {
    return IDXGIFactory6_MakeWindowAssociation(factory, window, DXGI_MWA_NO_WINDOW_CHANGES | DXGI_MWA_NO_ALT_ENTER);
}
int32_t bgame_d3d12_chain_ahead(IDXGISwapChain3* chain, uint32_t pictures) { return IDXGISwapChain3_SetMaximumFrameLatency(chain, pictures); }
HANDLE bgame_d3d12_chain_turn(IDXGISwapChain3* chain) { return IDXGISwapChain3_GetFrameLatencyWaitableObject(chain); }
uint32_t bgame_d3d12_turn_wait(HANDLE turn, uint32_t milliseconds) { return WaitForSingleObjectEx(turn, milliseconds, FALSE); }
void bgame_d3d12_turn_end(HANDLE turn) { CloseHandle(turn); }
int32_t bgame_d3d12_chain_resize(IDXGISwapChain3* chain, uint32_t count, uint32_t width, uint32_t height, uint32_t format, uint32_t flags) {
    return IDXGISwapChain3_ResizeBuffers(chain, count, width, height, format, flags);
}
uint32_t bgame_d3d12_chain_place(IDXGISwapChain3* chain) { return IDXGISwapChain3_GetCurrentBackBufferIndex(chain); }
ID3D12Resource* bgame_d3d12_chain_picture(IDXGISwapChain3* chain, uint32_t place, int32_t* hr) {
    MAKE(IDXGISwapChain3_GetBuffer(chain, place, &IID_ID3D12Resource, &made));
}
int32_t bgame_d3d12_present(IDXGISwapChain3* chain, uint32_t interval, uint32_t flags) {
    DXGI_PRESENT_PARAMETERS p = {0};
    return IDXGISwapChain3_Present1(chain, interval, flags, &p);
}
