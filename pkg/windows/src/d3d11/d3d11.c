// Each function is one call to the system, with what that call wants filled in and what it gives taken apart. All
// logic, all lifetimes and all checks are in Blood, beside this file.
// A downloaded package can't call a COM method itself: docs/guide/packages.md.
#define COBJMACROS
#define INITGUID
#define WIN32_LEAN_AND_MEAN
#include <d3d11_1.h>
#include <dxgi1_5.h>
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

// --- Opening ---

ID3D11Device* bgame_d3d11_create_device(uint32_t driver, uint32_t flags, HRESULT* hr) {
    const D3D_FEATURE_LEVEL levels[] = { D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0 };
    ID3D11Device* out = NULL;
    *hr = D3D11CreateDevice(NULL, (D3D_DRIVER_TYPE)driver, NULL, flags, levels, 2, D3D11_SDK_VERSION, &out, NULL, NULL);
    return out;
}
ID3D11DeviceContext* bgame_d3d11_get_context(ID3D11Device* d) {
    ID3D11DeviceContext* out = NULL;
    ID3D11Device_GetImmediateContext(d, &out);
    return out;
}
void* bgame_d3d11_as_context1(IUnknown* o, HRESULT* hr) { void* out = NULL; *hr = IUnknown_QueryInterface(o, &IID_ID3D11DeviceContext1, &out); return out; }
void* bgame_d3d11_as_dxgi_device2(IUnknown* o, HRESULT* hr) { void* out = NULL; *hr = IUnknown_QueryInterface(o, &IID_IDXGIDevice2, &out); return out; }
void* bgame_d3d11_as_factory5(IUnknown* o, HRESULT* hr) { void* out = NULL; *hr = IUnknown_QueryInterface(o, &IID_IDXGIFactory5, &out); return out; }
void* bgame_d3d11_as_info_queue(IUnknown* o, HRESULT* hr) { void* out = NULL; *hr = IUnknown_QueryInterface(o, &IID_ID3D11InfoQueue, &out); return out; }
IDXGIAdapter* bgame_d3d11_get_adapter(IDXGIDevice2* d, HRESULT* hr) { IDXGIAdapter* out = NULL; *hr = IDXGIDevice2_GetAdapter(d, &out); return out; }
void* bgame_d3d11_get_factory2(IDXGIAdapter* a, HRESULT* hr) { void* out = NULL; *hr = IDXGIAdapter_GetParent(a, &IID_IDXGIFactory2, &out); return out; }
HRESULT bgame_d3d11_own_memory(IDXGIAdapter* a, uint64_t* bytes) {
    DXGI_ADAPTER_DESC d = { 0 };
    HRESULT hr = IDXGIAdapter_GetDesc(a, &d);
    *bytes = d.DedicatedVideoMemory;
    return hr;
}
HRESULT bgame_d3d11_can_offset_constants(ID3D11Device* d, uint32_t* yes) {
    D3D11_FEATURE_DATA_D3D11_OPTIONS o = { 0 };
    HRESULT hr = ID3D11Device_CheckFeatureSupport(d, D3D11_FEATURE_D3D11_OPTIONS, &o, sizeof o);
    *yes = (uint32_t)o.ConstantBufferOffsetting;
    return hr;
}
HRESULT bgame_d3d11_can_tear(IDXGIFactory5* f, uint32_t* yes) {
    BOOL b = FALSE;
    HRESULT hr = IDXGIFactory5_CheckFeatureSupport(f, DXGI_FEATURE_PRESENT_ALLOW_TEARING, &b, sizeof b);
    *yes = (uint32_t)b;
    return hr;
}
HRESULT bgame_d3d11_set_latency(IDXGIDevice2* d, uint32_t frames) { return IDXGIDevice2_SetMaximumFrameLatency(d, frames); }
uint32_t bgame_d3d11_release(IUnknown* o) { return IUnknown_Release(o); }
HRESULT bgame_d3d11_removed_reason(ID3D11Device* d) { return ID3D11Device_GetDeviceRemovedReason(d); }

// --- The debug layer ---

uint64_t bgame_d3d11_messages(ID3D11InfoQueue* q) { return ID3D11InfoQueue_GetNumStoredMessages(q); }
void bgame_d3d11_clear_messages(ID3D11InfoQueue* q) { ID3D11InfoQueue_ClearStoredMessages(q); }
HRESULT bgame_d3d11_message(ID3D11InfoQueue* q, uint64_t at, uint32_t* severity, uint32_t* id, uint8_t* text, size_t room, uint64_t* length) {
    alignas(D3D11_MESSAGE) char bytes[4096];
    D3D11_MESSAGE* m = (D3D11_MESSAGE*)bytes;
    SIZE_T size = sizeof bytes;
    HRESULT hr = ID3D11InfoQueue_GetMessage(q, at, m, &size);
    if (FAILED(hr)) return hr;
    *severity = (uint32_t)m->Severity;
    *id = (uint32_t)m->ID;
    *length = min(m->DescriptionByteLength, room);
    memcpy(text, m->pDescription, *length);
    return hr;
}

HRESULT bgame_d3d11_hear_all(ID3D11InfoQueue* q) { return ID3D11InfoQueue_PushEmptyStorageFilter(q); }
HRESULT bgame_d3d11_keep_messages(ID3D11InfoQueue* q, uint64_t count) { return ID3D11InfoQueue_SetMessageCountLimit(q, count); }

// --- Things ---

ID3D11Buffer* bgame_d3d11_create_buffer(ID3D11Device* d, uint32_t size, uint32_t usage, uint32_t bind, uint32_t cpu, uint32_t misc, HRESULT* hr) {
    const D3D11_BUFFER_DESC desc = { size, (D3D11_USAGE)usage, bind, cpu, misc, 0 };
    ID3D11Buffer* out = NULL;
    *hr = ID3D11Device_CreateBuffer(d, &desc, NULL, &out);
    return out;
}
ID3D11Texture2D* bgame_d3d11_create_texture(ID3D11Device* d, uint32_t width, uint32_t height, uint32_t mips, uint32_t layers, uint32_t format, uint32_t usage, uint32_t bind, uint32_t cpu, HRESULT* hr) {
    const D3D11_TEXTURE2D_DESC desc = { width, height, mips, layers, (DXGI_FORMAT)format, { 1, 0 }, (D3D11_USAGE)usage, bind, cpu, 0 };
    ID3D11Texture2D* out = NULL;
    *hr = ID3D11Device_CreateTexture2D(d, &desc, NULL, &out);
    return out;
}
ID3D11SamplerState* bgame_d3d11_create_sampler(ID3D11Device* d, uint32_t filter, uint32_t u, uint32_t v, uint32_t anisotropy, uint32_t compare, float lod_min, float lod_max, HRESULT* hr) {
    const D3D11_SAMPLER_DESC desc = {
        .Filter = (D3D11_FILTER)filter, .AddressU = (D3D11_TEXTURE_ADDRESS_MODE)u, .AddressV = (D3D11_TEXTURE_ADDRESS_MODE)v, .AddressW = D3D11_TEXTURE_ADDRESS_CLAMP,
        .MaxAnisotropy = anisotropy, .ComparisonFunc = (D3D11_COMPARISON_FUNC)compare, .MinLOD = lod_min, .MaxLOD = lod_max,
    };
    ID3D11SamplerState* out = NULL;
    *hr = ID3D11Device_CreateSamplerState(d, &desc, &out);
    return out;
}
ID3D11Query* bgame_d3d11_create_query(ID3D11Device* d, uint32_t kind, HRESULT* hr) {
    const D3D11_QUERY_DESC desc = { (D3D11_QUERY)kind, 0 };
    ID3D11Query* out = NULL;
    *hr = ID3D11Device_CreateQuery(d, &desc, &out);
    return out;
}

// --- Views ---

ID3D11ShaderResourceView* bgame_d3d11_view_words(ID3D11Device* d, ID3D11Resource* r, uint32_t first, uint32_t count, HRESULT* hr) {
    const D3D11_SHADER_RESOURCE_VIEW_DESC desc = { .Format = DXGI_FORMAT_R32_TYPELESS, .ViewDimension = D3D11_SRV_DIMENSION_BUFFEREX, .BufferEx = { first, count, D3D11_BUFFEREX_SRV_FLAG_RAW } };
    ID3D11ShaderResourceView* out = NULL;
    *hr = ID3D11Device_CreateShaderResourceView(d, r, &desc, &out);
    return out;
}
ID3D11ShaderResourceView* bgame_d3d11_view_flat(ID3D11Device* d, ID3D11Resource* r, uint32_t format, uint32_t mip, uint32_t mips, HRESULT* hr) {
    const D3D11_SHADER_RESOURCE_VIEW_DESC desc = { .Format = (DXGI_FORMAT)format, .ViewDimension = D3D11_SRV_DIMENSION_TEXTURE2D, .Texture2D = { mip, mips } };
    ID3D11ShaderResourceView* out = NULL;
    *hr = ID3D11Device_CreateShaderResourceView(d, r, &desc, &out);
    return out;
}
ID3D11ShaderResourceView* bgame_d3d11_view_layers(ID3D11Device* d, ID3D11Resource* r, uint32_t format, uint32_t mip, uint32_t mips, uint32_t layer, uint32_t layers, HRESULT* hr) {
    const D3D11_SHADER_RESOURCE_VIEW_DESC desc = { .Format = (DXGI_FORMAT)format, .ViewDimension = D3D11_SRV_DIMENSION_TEXTURE2DARRAY, .Texture2DArray = { mip, mips, layer, layers } };
    ID3D11ShaderResourceView* out = NULL;
    *hr = ID3D11Device_CreateShaderResourceView(d, r, &desc, &out);
    return out;
}
ID3D11UnorderedAccessView* bgame_d3d11_write_words(ID3D11Device* d, ID3D11Resource* r, uint32_t first, uint32_t count, HRESULT* hr) {
    const D3D11_UNORDERED_ACCESS_VIEW_DESC desc = { .Format = DXGI_FORMAT_R32_TYPELESS, .ViewDimension = D3D11_UAV_DIMENSION_BUFFER, .Buffer = { first, count, D3D11_BUFFER_UAV_FLAG_RAW } };
    ID3D11UnorderedAccessView* out = NULL;
    *hr = ID3D11Device_CreateUnorderedAccessView(d, r, &desc, &out);
    return out;
}
ID3D11UnorderedAccessView* bgame_d3d11_write_flat(ID3D11Device* d, ID3D11Resource* r, uint32_t format, uint32_t mip, HRESULT* hr) {
    const D3D11_UNORDERED_ACCESS_VIEW_DESC desc = { .Format = (DXGI_FORMAT)format, .ViewDimension = D3D11_UAV_DIMENSION_TEXTURE2D, .Texture2D = { mip } };
    ID3D11UnorderedAccessView* out = NULL;
    *hr = ID3D11Device_CreateUnorderedAccessView(d, r, &desc, &out);
    return out;
}
ID3D11UnorderedAccessView* bgame_d3d11_write_layers(ID3D11Device* d, ID3D11Resource* r, uint32_t format, uint32_t mip, uint32_t layer, uint32_t layers, HRESULT* hr) {
    const D3D11_UNORDERED_ACCESS_VIEW_DESC desc = { .Format = (DXGI_FORMAT)format, .ViewDimension = D3D11_UAV_DIMENSION_TEXTURE2DARRAY, .Texture2DArray = { mip, layer, layers } };
    ID3D11UnorderedAccessView* out = NULL;
    *hr = ID3D11Device_CreateUnorderedAccessView(d, r, &desc, &out);
    return out;
}
ID3D11RenderTargetView* bgame_d3d11_target_flat(ID3D11Device* d, ID3D11Resource* r, uint32_t format, uint32_t mip, HRESULT* hr) {
    const D3D11_RENDER_TARGET_VIEW_DESC desc = { .Format = (DXGI_FORMAT)format, .ViewDimension = D3D11_RTV_DIMENSION_TEXTURE2D, .Texture2D = { mip } };
    ID3D11RenderTargetView* out = NULL;
    *hr = ID3D11Device_CreateRenderTargetView(d, r, &desc, &out);
    return out;
}
ID3D11RenderTargetView* bgame_d3d11_target_layer(ID3D11Device* d, ID3D11Resource* r, uint32_t format, uint32_t mip, uint32_t layer, HRESULT* hr) {
    const D3D11_RENDER_TARGET_VIEW_DESC desc = { .Format = (DXGI_FORMAT)format, .ViewDimension = D3D11_RTV_DIMENSION_TEXTURE2DARRAY, .Texture2DArray = { mip, layer, 1 } };
    ID3D11RenderTargetView* out = NULL;
    *hr = ID3D11Device_CreateRenderTargetView(d, r, &desc, &out);
    return out;
}
ID3D11DepthStencilView* bgame_d3d11_depth_flat(ID3D11Device* d, ID3D11Resource* r, uint32_t flags, uint32_t mip, HRESULT* hr) {
    const D3D11_DEPTH_STENCIL_VIEW_DESC desc = { .Format = DXGI_FORMAT_D32_FLOAT, .ViewDimension = D3D11_DSV_DIMENSION_TEXTURE2D, .Flags = flags, .Texture2D = { mip } };
    ID3D11DepthStencilView* out = NULL;
    *hr = ID3D11Device_CreateDepthStencilView(d, r, &desc, &out);
    return out;
}
ID3D11DepthStencilView* bgame_d3d11_depth_layer(ID3D11Device* d, ID3D11Resource* r, uint32_t flags, uint32_t mip, uint32_t layer, HRESULT* hr) {
    const D3D11_DEPTH_STENCIL_VIEW_DESC desc = { .Format = DXGI_FORMAT_D32_FLOAT, .ViewDimension = D3D11_DSV_DIMENSION_TEXTURE2DARRAY, .Flags = flags, .Texture2DArray = { mip, layer, 1 } };
    ID3D11DepthStencilView* out = NULL;
    *hr = ID3D11Device_CreateDepthStencilView(d, r, &desc, &out);
    return out;
}

// --- Pipelines ---

ID3D11VertexShader* bgame_d3d11_create_vertex_shader(ID3D11Device* d, const uint8_t* code, size_t size, HRESULT* hr) {
    ID3D11VertexShader* out = NULL;
    *hr = ID3D11Device_CreateVertexShader(d, code, size, NULL, &out);
    return out;
}
ID3D11PixelShader* bgame_d3d11_create_pixel_shader(ID3D11Device* d, const uint8_t* code, size_t size, HRESULT* hr) {
    ID3D11PixelShader* out = NULL;
    *hr = ID3D11Device_CreatePixelShader(d, code, size, NULL, &out);
    return out;
}
ID3D11ComputeShader* bgame_d3d11_create_compute_shader(ID3D11Device* d, const uint8_t* code, size_t size, HRESULT* hr) {
    ID3D11ComputeShader* out = NULL;
    *hr = ID3D11Device_CreateComputeShader(d, code, size, NULL, &out);
    return out;
}
// `VertexInput` in calls.blood. The real one points to the name, which is the same for all.
typedef struct { uint32_t location, format, slot, offset, per_instance, step; } VertexInput;
ID3D11InputLayout* bgame_d3d11_create_input_layout(ID3D11Device* d, const VertexInput* from, size_t count, const uint8_t* code, size_t size, HRESULT* hr) {
    D3D11_INPUT_ELEMENT_DESC to[D3D11_IA_VERTEX_INPUT_STRUCTURE_ELEMENT_COUNT];
    for (size_t i = 0; i < count; i++)
        to[i] = (D3D11_INPUT_ELEMENT_DESC){ "LOC", from[i].location, (DXGI_FORMAT)from[i].format, from[i].slot, from[i].offset, (D3D11_INPUT_CLASSIFICATION)from[i].per_instance, from[i].step };
    ID3D11InputLayout* out = NULL;
    *hr = ID3D11Device_CreateInputLayout(d, to, (UINT)count, code, size, &out);
    return out;
}
// `TargetBlend` in calls.blood is D3D11_RENDER_TARGET_BLEND_DESC.
uint64_t bgame_d3d11_blend_size(void) { return sizeof(D3D11_RENDER_TARGET_BLEND_DESC); }
ID3D11BlendState* bgame_d3d11_create_blend(ID3D11Device* d, const D3D11_RENDER_TARGET_BLEND_DESC* targets, size_t count, HRESULT* hr) {
    D3D11_BLEND_DESC desc = { .IndependentBlendEnable = TRUE };
    memcpy(desc.RenderTarget, targets, count * sizeof *targets);
    ID3D11BlendState* out = NULL;
    *hr = ID3D11Device_CreateBlendState(d, &desc, &out);
    return out;
}
ID3D11DepthStencilState* bgame_d3d11_create_depth_state(ID3D11Device* d, uint32_t on, uint32_t write, uint32_t compare, HRESULT* hr) {
    const D3D11_DEPTH_STENCIL_DESC desc = { .DepthEnable = (BOOL)on, .DepthWriteMask = (D3D11_DEPTH_WRITE_MASK)write, .DepthFunc = (D3D11_COMPARISON_FUNC)compare };
    ID3D11DepthStencilState* out = NULL;
    *hr = ID3D11Device_CreateDepthStencilState(d, &desc, &out);
    return out;
}
ID3D11RasterizerState* bgame_d3d11_create_raster(ID3D11Device* d, uint32_t cull, uint32_t ccw, int32_t bias, float slope, HRESULT* hr) {
    const D3D11_RASTERIZER_DESC desc = {
        .FillMode = D3D11_FILL_SOLID, .CullMode = (D3D11_CULL_MODE)cull, .FrontCounterClockwise = (BOOL)ccw,
        .DepthBias = bias, .SlopeScaledDepthBias = slope, .DepthClipEnable = TRUE, .ScissorEnable = TRUE,
    };
    ID3D11RasterizerState* out = NULL;
    *hr = ID3D11Device_CreateRasterizerState(d, &desc, &out);
    return out;
}

// --- Memory ---

void bgame_d3d11_update_all(ID3D11DeviceContext1* c, ID3D11Resource* to, const uint8_t* bytes, size_t size) {
    (void)size;
    ID3D11DeviceContext1_UpdateSubresource(c, to, 0, NULL, bytes, 0, 0);
}
void bgame_d3d11_update_bytes(ID3D11DeviceContext1* c, ID3D11Resource* to, uint32_t at, const uint8_t* bytes, size_t size) {
    const D3D11_BOX box = { at, 0, 0, at + (UINT)size, 1, 1 };
    ID3D11DeviceContext1_UpdateSubresource(c, to, 0, &box, bytes, 0, 0);
}
void bgame_d3d11_update_pixels(ID3D11DeviceContext1* c, ID3D11Resource* to, uint32_t sub, uint32_t x, uint32_t y, uint32_t width, uint32_t height, uint32_t pitch, const uint8_t* bytes, size_t size) {
    (void)size;
    const D3D11_BOX box = { x, y, 0, x + width, y + height, 1 };
    ID3D11DeviceContext1_UpdateSubresource(c, to, sub, &box, bytes, pitch, 0);
}
void bgame_d3d11_copy_bytes(ID3D11DeviceContext1* c, ID3D11Resource* to, uint32_t to_at, ID3D11Resource* from, uint32_t from_at, uint32_t size) {
    const D3D11_BOX box = { from_at, 0, 0, from_at + size, 1, 1 };
    ID3D11DeviceContext1_CopySubresourceRegion(c, to, 0, to_at, 0, 0, from, 0, &box);
}
void bgame_d3d11_copy_pixels(ID3D11DeviceContext1* c, ID3D11Resource* to, uint32_t to_sub, uint32_t to_x, uint32_t to_y, ID3D11Resource* from, uint32_t from_sub, uint32_t x, uint32_t y, uint32_t width, uint32_t height) {
    const D3D11_BOX box = { x, y, 0, x + width, y + height, 1 };
    ID3D11DeviceContext1_CopySubresourceRegion(c, to, to_sub, to_x, to_y, 0, from, from_sub, &box);
}
const uint8_t* bgame_d3d11_map(ID3D11DeviceContext1* c, ID3D11Resource* r, uint32_t* pitch, HRESULT* hr) {
    D3D11_MAPPED_SUBRESOURCE m = { 0 };
    *hr = ID3D11DeviceContext1_Map(c, r, 0, D3D11_MAP_READ, 0, &m);
    *pitch = m.RowPitch;
    return m.pData;
}
void bgame_d3d11_copy_out(const uint8_t* mapped, uint64_t from, uint8_t* out, size_t room, uint64_t at, uint64_t size) {
    (void)room;
    memcpy(out + at, mapped + from, size);
}
void bgame_d3d11_unmap(ID3D11DeviceContext1* c, ID3D11Resource* r) { ID3D11DeviceContext1_Unmap(c, r, 0); }

// --- Commands ---

void bgame_d3d11_clear_state(ID3D11DeviceContext1* c) { ID3D11DeviceContext1_ClearState(c); }
void bgame_d3d11_flush(ID3D11DeviceContext1* c) { ID3D11DeviceContext1_Flush(c); }
void bgame_d3d11_set_targets(ID3D11DeviceContext1* c, ID3D11RenderTargetView* const* colors, size_t count, ID3D11DepthStencilView* depth) {
    ID3D11DeviceContext1_OMSetRenderTargets(c, (UINT)count, colors, depth);
}
void bgame_d3d11_clear_color(ID3D11DeviceContext1* c, ID3D11RenderTargetView* v, float r, float g, float b, float a) {
    ID3D11DeviceContext1_ClearRenderTargetView(c, v, ((const FLOAT[4]){ r, g, b, a }));
}
void bgame_d3d11_clear_depth(ID3D11DeviceContext1* c, ID3D11DepthStencilView* v, float depth) { ID3D11DeviceContext1_ClearDepthStencilView(c, v, D3D11_CLEAR_DEPTH, depth, 0); }
void bgame_d3d11_discard_color(ID3D11DeviceContext1* c, ID3D11RenderTargetView* v) { ID3D11DeviceContext1_DiscardView(c, (ID3D11View*)v); }
void bgame_d3d11_discard_depth(ID3D11DeviceContext1* c, ID3D11DepthStencilView* v) { ID3D11DeviceContext1_DiscardView(c, (ID3D11View*)v); }
void bgame_d3d11_set_viewport(ID3D11DeviceContext1* c, float x, float y, float width, float height) {
    const D3D11_VIEWPORT v = { x, y, width, height, 0, 1 };
    ID3D11DeviceContext1_RSSetViewports(c, 1, &v);
}
void bgame_d3d11_set_scissor(ID3D11DeviceContext1* c, uint32_t x, uint32_t y, uint32_t width, uint32_t height) {
    const D3D11_RECT r = { (LONG)x, (LONG)y, (LONG)(x + width), (LONG)(y + height) };
    ID3D11DeviceContext1_RSSetScissorRects(c, 1, &r);
}
void bgame_d3d11_set_vertex_shader(ID3D11DeviceContext1* c, ID3D11VertexShader* s) { ID3D11DeviceContext1_VSSetShader(c, s, NULL, 0); }
void bgame_d3d11_set_pixel_shader(ID3D11DeviceContext1* c, ID3D11PixelShader* s) { ID3D11DeviceContext1_PSSetShader(c, s, NULL, 0); }
void bgame_d3d11_set_compute_shader(ID3D11DeviceContext1* c, ID3D11ComputeShader* s) { ID3D11DeviceContext1_CSSetShader(c, s, NULL, 0); }
void bgame_d3d11_set_input_layout(ID3D11DeviceContext1* c, ID3D11InputLayout* l) { ID3D11DeviceContext1_IASetInputLayout(c, l); }
void bgame_d3d11_set_topology(ID3D11DeviceContext1* c, uint32_t t) { ID3D11DeviceContext1_IASetPrimitiveTopology(c, (D3D11_PRIMITIVE_TOPOLOGY)t); }
void bgame_d3d11_set_blend(ID3D11DeviceContext1* c, ID3D11BlendState* s) { ID3D11DeviceContext1_OMSetBlendState(c, s, NULL, 0xFFFFFFFF); }
void bgame_d3d11_set_depth_state(ID3D11DeviceContext1* c, ID3D11DepthStencilState* s) { ID3D11DeviceContext1_OMSetDepthStencilState(c, s, 0); }
void bgame_d3d11_set_raster(ID3D11DeviceContext1* c, ID3D11RasterizerState* s) { ID3D11DeviceContext1_RSSetState(c, s); }
void bgame_d3d11_set_vertex_buffer(ID3D11DeviceContext1* c, uint32_t slot, ID3D11Buffer* b, uint32_t stride, uint32_t offset) {
    ID3D11DeviceContext1_IASetVertexBuffers(c, slot, 1, &b, &stride, &offset);
}
void bgame_d3d11_set_index_buffer(ID3D11DeviceContext1* c, ID3D11Buffer* b, uint32_t format, uint32_t offset) { ID3D11DeviceContext1_IASetIndexBuffer(c, b, (DXGI_FORMAT)format, offset); }

// Slots `from` to `to` of a list that begins at slot 0.
void bgame_d3d11_vertex_constants(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11Buffer* const* b, size_t n, const uint32_t* first, size_t n2, const uint32_t* count, size_t n3) {
    (void)n, (void)n2, (void)n3;
    ID3D11DeviceContext1_VSSetConstantBuffers1(c, from, to - from, b + from, first + from, count + from);
}
void bgame_d3d11_pixel_constants(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11Buffer* const* b, size_t n, const uint32_t* first, size_t n2, const uint32_t* count, size_t n3) {
    (void)n, (void)n2, (void)n3;
    ID3D11DeviceContext1_PSSetConstantBuffers1(c, from, to - from, b + from, first + from, count + from);
}
void bgame_d3d11_compute_constants(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11Buffer* const* b, size_t n, const uint32_t* first, size_t n2, const uint32_t* count, size_t n3) {
    (void)n, (void)n2, (void)n3;
    ID3D11DeviceContext1_CSSetConstantBuffers1(c, from, to - from, b + from, first + from, count + from);
}
void bgame_d3d11_vertex_views(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11ShaderResourceView* const* v, size_t n) { (void)n; ID3D11DeviceContext1_VSSetShaderResources(c, from, to - from, v + from); }
void bgame_d3d11_pixel_views(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11ShaderResourceView* const* v, size_t n) { (void)n; ID3D11DeviceContext1_PSSetShaderResources(c, from, to - from, v + from); }
void bgame_d3d11_compute_views(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11ShaderResourceView* const* v, size_t n) { (void)n; ID3D11DeviceContext1_CSSetShaderResources(c, from, to - from, v + from); }
void bgame_d3d11_vertex_samplers(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11SamplerState* const* s, size_t n) { (void)n; ID3D11DeviceContext1_VSSetSamplers(c, from, to - from, s + from); }
void bgame_d3d11_pixel_samplers(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11SamplerState* const* s, size_t n) { (void)n; ID3D11DeviceContext1_PSSetSamplers(c, from, to - from, s + from); }
void bgame_d3d11_compute_samplers(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11SamplerState* const* s, size_t n) { (void)n; ID3D11DeviceContext1_CSSetSamplers(c, from, to - from, s + from); }
void bgame_d3d11_compute_writes(ID3D11DeviceContext1* c, uint32_t from, uint32_t to, ID3D11UnorderedAccessView* const* v, size_t n) { (void)n; ID3D11DeviceContext1_CSSetUnorderedAccessViews(c, from, to - from, v + from, NULL); }

void bgame_d3d11_draw(ID3D11DeviceContext1* c, uint32_t vertices, uint32_t instances, uint32_t first_vertex, uint32_t first_instance) {
    ID3D11DeviceContext1_DrawInstanced(c, vertices, instances, first_vertex, first_instance);
}
void bgame_d3d11_draw_indexed(ID3D11DeviceContext1* c, uint32_t indices, uint32_t instances, uint32_t first_index, int32_t base_vertex, uint32_t first_instance) {
    ID3D11DeviceContext1_DrawIndexedInstanced(c, indices, instances, first_index, base_vertex, first_instance);
}
void bgame_d3d11_draw_indirect(ID3D11DeviceContext1* c, ID3D11Buffer* b, uint32_t at) { ID3D11DeviceContext1_DrawInstancedIndirect(c, b, at); }
void bgame_d3d11_draw_indexed_indirect(ID3D11DeviceContext1* c, ID3D11Buffer* b, uint32_t at) { ID3D11DeviceContext1_DrawIndexedInstancedIndirect(c, b, at); }
void bgame_d3d11_dispatch(ID3D11DeviceContext1* c, uint32_t x, uint32_t y, uint32_t z) { ID3D11DeviceContext1_Dispatch(c, x, y, z); }
void bgame_d3d11_dispatch_indirect(ID3D11DeviceContext1* c, ID3D11Buffer* b, uint32_t at) { ID3D11DeviceContext1_DispatchIndirect(c, b, at); }

// --- When the card is done ---

void bgame_d3d11_begin_query(ID3D11DeviceContext1* c, ID3D11Query* q) { ID3D11DeviceContext1_Begin(c, (ID3D11Asynchronous*)q); }
void bgame_d3d11_end_query(ID3D11DeviceContext1* c, ID3D11Query* q) { ID3D11DeviceContext1_End(c, (ID3D11Asynchronous*)q); }
HRESULT bgame_d3d11_ticks(ID3D11DeviceContext1* c, ID3D11Query* q, uint64_t* ticks) { return ID3D11DeviceContext1_GetData(c, (ID3D11Asynchronous*)q, ticks, sizeof *ticks, 0); }
HRESULT bgame_d3d11_frequency(ID3D11DeviceContext1* c, ID3D11Query* q, uint64_t* frequency, uint32_t* disjoint) {
    D3D11_QUERY_DATA_TIMESTAMP_DISJOINT d = { 0 };
    HRESULT hr = ID3D11DeviceContext1_GetData(c, (ID3D11Asynchronous*)q, &d, sizeof d, 0);
    *frequency = d.Frequency;
    *disjoint = (uint32_t)d.Disjoint;
    return hr;
}
void* bgame_d3d11_create_event(void) { return CreateEventW(NULL, FALSE, FALSE, NULL); }
void bgame_d3d11_close_event(void* e) { CloseHandle(e); }
uint32_t bgame_d3d11_wait_event(void* e, uint32_t milliseconds) { return WaitForSingleObject(e, milliseconds); }
HRESULT bgame_d3d11_enqueue_event(IDXGIDevice2* d, void* e) { return IDXGIDevice2_EnqueueSetEvent(d, e); }

// --- The window ---

int64_t bgame_d3d11_window_scale(HWND w) { return (int64_t)GetWindowDpiAwarenessContext(w); }
int64_t bgame_d3d11_set_scale(int64_t scale) { return (int64_t)SetThreadDpiAwarenessContext((DPI_AWARENESS_CONTEXT)scale); }
uint32_t bgame_d3d11_window_size(HWND w, uint32_t* width, uint32_t* height) {
    RECT r = { 0 };
    BOOL ok = GetClientRect(w, &r);
    *width = (uint32_t)r.right;
    *height = (uint32_t)r.bottom;
    return (uint32_t)ok;
}
IDXGISwapChain1* bgame_d3d11_create_swapchain(IDXGIFactory2* f, IUnknown* device, HWND w, uint32_t width, uint32_t height, uint32_t format, uint32_t pictures, uint32_t flags, HRESULT* hr) {
    const DXGI_SWAP_CHAIN_DESC1 desc = {
        .Width = width, .Height = height, .Format = (DXGI_FORMAT)format, .SampleDesc = { 1, 0 }, .BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT, .BufferCount = pictures,
        .Scaling = DXGI_SCALING_NONE, .SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD, .AlphaMode = DXGI_ALPHA_MODE_IGNORE, .Flags = flags,
    };
    IDXGISwapChain1* out = NULL;
    *hr = IDXGIFactory2_CreateSwapChainForHwnd(f, device, w, &desc, NULL, NULL, &out);
    return out;
}
HRESULT bgame_d3d11_leave_keys_alone(IDXGIFactory2* f, HWND w) { return IDXGIFactory2_MakeWindowAssociation(f, w, DXGI_MWA_NO_WINDOW_CHANGES | DXGI_MWA_NO_ALT_ENTER); }
HRESULT bgame_d3d11_resize(IDXGISwapChain1* s, uint32_t width, uint32_t height, uint32_t flags) { return IDXGISwapChain1_ResizeBuffers(s, 0, width, height, DXGI_FORMAT_UNKNOWN, flags); }
void* bgame_d3d11_get_picture(IDXGISwapChain1* s, HRESULT* hr) { void* out = NULL; *hr = IDXGISwapChain1_GetBuffer(s, 0, &IID_ID3D11Texture2D, &out); return out; }
HRESULT bgame_d3d11_present(IDXGISwapChain1* s, uint32_t interval, uint32_t flags) { return IDXGISwapChain1_Present(s, interval, flags); }
