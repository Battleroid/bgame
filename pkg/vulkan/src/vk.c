// The calls that bgame_vulkan makes. One short function for one call of the driver, no logic, and no state but the table
// of function pointers: everything else is Blood. A struct that points to others is put together here, on the stack.
//
// What Blood hands over: a slice is a pointer and a count, a `@repr(C)` struct a pointer, a handle the handle itself, and
// NULL for a handle that is `None`. Structs with the names of `native.blood` have the same fields there.
#include "vk_api.h"
#include <stdatomic.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

_Static_assert(sizeof(void*) == 8, "bgame_vulkan needs a system with 64 bits");

// --- The table ---------------------------------------------------------------------------------

#define GLOBAL_CALLS(X) \
    X(CreateInstance) X(EnumerateInstanceVersion) X(EnumerateInstanceExtensionProperties) X(EnumerateInstanceLayerProperties)
#define INSTANCE_CALLS(X) \
    X(DestroyInstance) X(EnumeratePhysicalDevices) X(GetPhysicalDeviceProperties2) X(GetPhysicalDeviceFeatures2) \
    X(GetPhysicalDeviceFormatProperties) X(GetPhysicalDeviceQueueFamilyProperties) X(GetPhysicalDeviceMemoryProperties) \
    X(EnumerateDeviceExtensionProperties) X(CreateDevice) X(GetDeviceProcAddr)
#define SURFACE_CALLS(X) \
    X(DestroySurfaceKHR) X(GetPhysicalDeviceSurfaceSupportKHR) X(GetPhysicalDeviceSurfaceCapabilitiesKHR) \
    X(GetPhysicalDeviceSurfaceFormatsKHR) X(GetPhysicalDeviceSurfacePresentModesKHR)
#define DEBUG_CALLS(X) X(CreateDebugUtilsMessengerEXT) X(DestroyDebugUtilsMessengerEXT)
#define DEVICE_CALLS(X) \
    X(DestroyDevice) X(DeviceWaitIdle) X(GetDeviceQueue) X(QueueSubmit) X(CreateSemaphore) X(DestroySemaphore) \
    X(GetSemaphoreCounterValue) X(WaitSemaphores) X(AllocateMemory) X(FreeMemory) X(MapMemory) \
    X(CreateBuffer) X(DestroyBuffer) X(GetBufferMemoryRequirements) X(BindBufferMemory) X(CreateImage) X(DestroyImage) \
    X(GetImageMemoryRequirements) X(BindImageMemory) X(CreateImageView) X(DestroyImageView) X(CreateSampler) X(DestroySampler) \
    X(CreateShaderModule) X(DestroyShaderModule) X(CreateDescriptorSetLayout) X(DestroyDescriptorSetLayout) \
    X(CreateDescriptorPool) X(DestroyDescriptorPool) X(AllocateDescriptorSets) X(FreeDescriptorSets) X(UpdateDescriptorSets) \
    X(CreatePipelineLayout) X(DestroyPipelineLayout) X(CreatePipelineCache) X(DestroyPipelineCache) \
    X(CreateGraphicsPipelines) X(CreateComputePipelines) X(DestroyPipeline) X(CreateQueryPool) X(DestroyQueryPool) \
    X(GetQueryPoolResults) X(CreateCommandPool) X(DestroyCommandPool) X(ResetCommandPool) X(AllocateCommandBuffers) \
    X(BeginCommandBuffer) X(EndCommandBuffer) X(CmdPipelineBarrier) X(CmdBindPipeline) X(CmdBindDescriptorSets) \
    X(CmdBindVertexBuffers) X(CmdBindIndexBuffer) X(CmdSetViewport) X(CmdSetScissor) X(CmdDraw) X(CmdDrawIndexed) \
    X(CmdDrawIndirect) X(CmdDrawIndexedIndirect) X(CmdDispatch) X(CmdDispatchIndirect) X(CmdFillBuffer) X(CmdCopyBuffer) \
    X(CmdCopyImage) X(CmdCopyBufferToImage) X(CmdCopyImageToBuffer) X(CmdClearColorImage) X(CmdClearDepthStencilImage) \
    X(CmdResetQueryPool) X(CmdWriteTimestamp)
#define SWAPCHAIN_CALLS(X) \
    X(CreateSwapchainKHR) X(DestroySwapchainKHR) X(GetSwapchainImagesKHR) X(AcquireNextImageKHR) X(QueuePresentKHR)

// Only where the card has units for rays.
#define RAY_CALLS(X) \
    X(GetBufferDeviceAddress) X(CreateAccelerationStructureKHR) X(DestroyAccelerationStructureKHR) X(GetAccelerationStructureBuildSizesKHR) \
    X(GetAccelerationStructureDeviceAddressKHR) X(CmdBuildAccelerationStructuresKHR)

#define FIELD(name) PFN_vk##name name;
typedef struct {
    PFN_vkGetInstanceProcAddr GetInstanceProcAddr;
    GLOBAL_CALLS(FIELD) INSTANCE_CALLS(FIELD) SURFACE_CALLS(FIELD) DEBUG_CALLS(FIELD) DEVICE_CALLS(FIELD) SWAPCHAIN_CALLS(FIELD) RAY_CALLS(FIELD)
    PFN_vkCmdBeginRendering CmdBeginRendering;
    PFN_vkCmdEndRendering CmdEndRendering;
} Table;

// Each `load` gives how many calls the driver doesn't have.
Table* bgame_vk_table_new(PFN_vkGetInstanceProcAddr loader) {
    Table* t = calloc(1, sizeof(Table));
    if (t) t->GetInstanceProcAddr = loader;
    return t;
}
void bgame_vk_table_free(Table* t) { free(t); }

#define FROM_LOADER(name) missing += !(t->name = (PFN_vk##name)t->GetInstanceProcAddr(NULL, "vk" #name));
#define FROM_INSTANCE(name) missing += !(t->name = (PFN_vk##name)t->GetInstanceProcAddr(instance, "vk" #name));
#define FROM_DEVICE(name) missing += !(t->name = (PFN_vk##name)t->GetDeviceProcAddr(device, "vk" #name));
uint32_t bgame_vk_load_global(Table* t) { uint32_t missing = 0; GLOBAL_CALLS(FROM_LOADER) return missing; }
uint32_t bgame_vk_load_instance(Table* t, VkInstance instance) { uint32_t missing = 0; INSTANCE_CALLS(FROM_INSTANCE) return missing; }
uint32_t bgame_vk_load_surface(Table* t, VkInstance instance) { uint32_t missing = 0; SURFACE_CALLS(FROM_INSTANCE) return missing; }
uint32_t bgame_vk_load_debug(Table* t, VkInstance instance) { uint32_t missing = 0; DEBUG_CALLS(FROM_INSTANCE) return missing; }
uint32_t bgame_vk_load_device(Table* t, VkDevice device, const char* begin_rendering, const char* end_rendering) {
    uint32_t missing = 0;
    DEVICE_CALLS(FROM_DEVICE)
    // Vulkan 1.2 has these two from an extension, under another name.
    missing += !(t->CmdBeginRendering = (PFN_vkCmdBeginRendering)t->GetDeviceProcAddr(device, begin_rendering));
    missing += !(t->CmdEndRendering = (PFN_vkCmdEndRendering)t->GetDeviceProcAddr(device, end_rendering));
    return missing;
}
uint32_t bgame_vk_load_swapchain(Table* t, VkDevice device) { uint32_t missing = 0; SWAPCHAIN_CALLS(FROM_DEVICE) return missing; }
uint32_t bgame_vk_load_rays(Table* t, VkDevice device) { uint32_t missing = 0; RAY_CALLS(FROM_DEVICE) return missing; }

// --- What the validation layer says ------------------------------------------------------------

// The driver calls back from whatever thread it likes, so each message reserves its own part of `text`.
typedef struct { _Atomic uint32_t errors; _Atomic size_t used; char text[65536]; } Log;

Log* bgame_vk_log_new(void) { return calloc(1, sizeof(Log)); }
void bgame_vk_log_free(Log* log) { free(log); }
uint32_t bgame_vk_log_errors(const Log* log) { return atomic_load(&log->errors); }
void bgame_vk_log_read(const Log* log, uint8_t* out, size_t n) { memcpy(out, log->text, n < sizeof log->text ? n : sizeof log->text); }

static VKAPI_ATTR VkBool32 VKAPI_CALL heard(VkDebugUtilsMessageSeverityFlagBitsEXT severity, VkDebugUtilsMessageTypeFlagsEXT types,
    const VkDebugUtilsMessengerCallbackDataEXT* data, void* user) {
    (void)types;
    Log* log = user;
    size_t n = strlen(data->pMessage), at = atomic_fetch_add(&log->used, n + 1);
    if (at < sizeof log->text && n + 1 < sizeof log->text - at) { memcpy(log->text + at, data->pMessage, n); log->text[at + n] = '\n'; }
    atomic_fetch_add(&log->errors, severity >= VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT);
    fprintf(stderr, "vulkan: %s\n", data->pMessage);
    return VK_FALSE;
}
static VkDebugUtilsMessengerCreateInfoEXT listener(Log* log) {
    return (VkDebugUtilsMessengerCreateInfoEXT){ .sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_MESSENGER_CREATE_INFO_EXT,
        .messageSeverity = VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT | VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT,
        .messageType = VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT, .pfnUserCallback = heard, .pUserData = log };
}
VkDebugUtilsMessengerEXT bgame_vk_create_messenger(const Table* t, VkInstance instance, Log* log, int32_t* result) {
    VkDebugUtilsMessengerEXT made = VK_NULL_HANDLE;
    VkDebugUtilsMessengerCreateInfoEXT info = listener(log);
    *result = t->CreateDebugUtilsMessengerEXT(instance, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_messenger(const Table* t, VkInstance instance, VkDebugUtilsMessengerEXT m) { t->DestroyDebugUtilsMessengerEXT(instance, m, NULL); }

// --- Instance ----------------------------------------------------------------------------------

// `names` are one after the other, each with a zero at its end.
enum { MAX_NAMES = 16 };
static uint32_t split(const char* names, size_t bytes, const char* out[MAX_NAMES]) {
    uint32_t n = 0;
    for (size_t at = 0; at < bytes && n < MAX_NAMES; at += strlen(names + at) + 1) out[n++] = names + at;
    return n;
}

int32_t bgame_vk_instance_version(const Table* t, uint32_t* version) { return t->EnumerateInstanceVersion(version); }
// These three fill `out` as far as it goes. An empty one only asks for `count`.
int32_t bgame_vk_instance_extensions(const Table* t, uint32_t* count, VkExtensionProperties* out, size_t n) {
    *count = (uint32_t)n;
    return t->EnumerateInstanceExtensionProperties(NULL, count, n ? out : NULL);
}
int32_t bgame_vk_layer_extensions(const Table* t, const char* layer, uint32_t* count, VkExtensionProperties* out, size_t n) {
    *count = (uint32_t)n;
    return t->EnumerateInstanceExtensionProperties(layer, count, n ? out : NULL);
}
int32_t bgame_vk_instance_layers(const Table* t, uint32_t* count, VkLayerProperties* out, size_t n) {
    *count = (uint32_t)n;
    return t->EnumerateInstanceLayerProperties(count, n ? out : NULL);
}
VkInstance bgame_vk_create_instance(const Table* t, uint32_t api, const char* layers, size_t layer_bytes, const char* extensions, size_t extension_bytes,
    Log* log, int32_t* result) {
    const char *layer_names[MAX_NAMES], *extension_names[MAX_NAMES];
    VkApplicationInfo app = { .sType = VK_STRUCTURE_TYPE_APPLICATION_INFO, .pEngineName = "bgame", .apiVersion = api };
    VkDebugUtilsMessengerCreateInfoEXT debug = listener(log);
    VkInstanceCreateInfo info = { .sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, .pNext = log ? &debug : NULL, .pApplicationInfo = &app,
        .enabledLayerCount = split(layers, layer_bytes, layer_names), .ppEnabledLayerNames = layer_names,
        .enabledExtensionCount = split(extensions, extension_bytes, extension_names), .ppEnabledExtensionNames = extension_names };
    VkInstance made = NULL;
    *result = t->CreateInstance(&info, NULL, &made);
    return made;
}
void bgame_vk_destroy_instance(const Table* t, VkInstance instance) { t->DestroyInstance(instance, NULL); }
void bgame_vk_destroy_surface(const Table* t, VkInstance instance, VkSurfaceKHR surface) { t->DestroySurfaceKHR(instance, surface, NULL); }

// --- Cards -------------------------------------------------------------------------------------

// The one at place `at`, or NULL after the last. More than so many no machine has.
enum { MAX_ADAPTERS = 32, MAX_IMAGES = 32 };
VkPhysicalDevice bgame_vk_adapter(const Table* t, VkInstance instance, uint32_t at, int32_t* result) {
    VkPhysicalDevice all[MAX_ADAPTERS];
    uint32_t count = MAX_ADAPTERS;
    *result = t->EnumeratePhysicalDevices(instance, &count, all);
    return *result >= 0 && at < count ? all[at] : NULL;
}

typedef struct {
    uint32_t api, kind, image_size, frame_width, frame_height, view_width, view_height, image_layers, uniform_range, storage_range, stage_storages, colors, outputs, outputs_combined;
    float anisotropy, period;
    uint64_t allocation, buffer_size;
    uint8_t name[256];
} AdapterInfo;

// `sizes`: the driver is of 1.3 and knows how large a buffer can be.
void bgame_vk_adapter_info(const Table* t, VkPhysicalDevice adapter, uint32_t sizes, AdapterInfo* out) {
    VkPhysicalDeviceMaintenance4Properties m4 = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MAINTENANCE_4_PROPERTIES, .maxBufferSize = UINT64_MAX };
    VkPhysicalDeviceMaintenance3Properties m3 = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MAINTENANCE_3_PROPERTIES, .pNext = sizes ? &m4 : NULL };
    VkPhysicalDeviceProperties2 p = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PROPERTIES_2, .pNext = &m3 };
    t->GetPhysicalDeviceProperties2(adapter, &p);
    const VkPhysicalDeviceLimits* l = &p.properties.limits;
    *out = (AdapterInfo){ .api = p.properties.apiVersion, .kind = p.properties.deviceType,
        .image_size = l->maxImageDimension2D, .frame_width = l->maxFramebufferWidth, .frame_height = l->maxFramebufferHeight,
        .view_width = l->maxViewportDimensions[0], .view_height = l->maxViewportDimensions[1], .image_layers = l->maxImageArrayLayers, .uniform_range = l->maxUniformBufferRange,
        .storage_range = l->maxStorageBufferRange, .stage_storages = l->maxPerStageDescriptorStorageBuffers,
        .colors = l->maxColorAttachments, .outputs = l->maxFragmentOutputAttachments,
        .outputs_combined = l->maxFragmentCombinedOutputResources, .anisotropy = l->maxSamplerAnisotropy, .period = l->timestampPeriod,
        .allocation = m3.maxMemoryAllocationSize, .buffer_size = m4.maxBufferSize };
    memcpy(out->name, p.properties.deviceName, sizeof out->name);
}

typedef struct { uint32_t robust, blend, anisotropy, index_u32, timeline, int8, rendering, image_robust; } AdapterFeatures;

// `rendering`, `images`: the driver knows of dynamic rendering, and of `robustImageAccess`, so it can be asked about them.
void bgame_vk_adapter_features(const Table* t, VkPhysicalDevice adapter, uint32_t rendering, uint32_t images, AdapterFeatures* out) {
    VkPhysicalDeviceImageRobustnessFeatures robust = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_IMAGE_ROBUSTNESS_FEATURES };
    VkPhysicalDeviceDynamicRenderingFeatures dynamic = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_DYNAMIC_RENDERING_FEATURES, .pNext = images ? &robust : NULL };
    VkPhysicalDeviceVulkan12Features v12 = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES, .pNext = rendering ? (void*)&dynamic : images ? &robust : NULL };
    VkPhysicalDeviceFeatures2 f = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2, .pNext = &v12 };
    t->GetPhysicalDeviceFeatures2(adapter, &f);
    *out = (AdapterFeatures){ f.features.robustBufferAccess, f.features.independentBlend, f.features.samplerAnisotropy,
        f.features.fullDrawIndexUint32, v12.timelineSemaphore, v12.shaderInt8, dynamic.dynamicRendering, robust.robustImageAccess };
}
typedef struct { uint32_t structures, queries, addresses, scratch_align; } RayInfo;

// Only for a driver that has the extensions for rays: another one doesn't know what it is asked.
void bgame_vk_adapter_rays(const Table* t, VkPhysicalDevice adapter, RayInfo* out) {
    VkPhysicalDeviceRayQueryFeaturesKHR queries = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_QUERY_FEATURES_KHR };
    VkPhysicalDeviceAccelerationStructureFeaturesKHR structures = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR, .pNext = &queries };
    VkPhysicalDeviceVulkan12Features v12 = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES, .pNext = &structures };
    VkPhysicalDeviceFeatures2 f = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2, .pNext = &v12 };
    t->GetPhysicalDeviceFeatures2(adapter, &f);
    VkPhysicalDeviceAccelerationStructurePropertiesKHR limits = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_PROPERTIES_KHR };
    VkPhysicalDeviceProperties2 p = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PROPERTIES_2, .pNext = &limits };
    t->GetPhysicalDeviceProperties2(adapter, &p);
    *out = (RayInfo){ structures.accelerationStructure, queries.rayQuery, v12.bufferDeviceAddress, limits.minAccelerationStructureScratchOffsetAlignment };
}
int32_t bgame_vk_adapter_extensions(const Table* t, VkPhysicalDevice adapter, uint32_t* count, VkExtensionProperties* out, size_t n) {
    *count = (uint32_t)n;
    return t->EnumerateDeviceExtensionProperties(adapter, NULL, count, n ? out : NULL);
}
void bgame_vk_adapter_memory(const Table* t, VkPhysicalDevice adapter, VkPhysicalDeviceMemoryProperties* out) { t->GetPhysicalDeviceMemoryProperties(adapter, out); }
void bgame_vk_adapter_families(const Table* t, VkPhysicalDevice adapter, uint32_t* count, VkQueueFamilyProperties* out, size_t n) {
    *count = (uint32_t)n;
    t->GetPhysicalDeviceQueueFamilyProperties(adapter, count, n ? out : NULL);
}
// What an image with the best tiling can be used for.
uint32_t bgame_vk_format_features(const Table* t, VkPhysicalDevice adapter, uint32_t format) {
    VkFormatProperties p;
    t->GetPhysicalDeviceFormatProperties(adapter, format, &p);
    return p.optimalTilingFeatures;
}

// `rays`: `extensions` has those for rays.
VkDevice bgame_vk_create_device(const Table* t, VkPhysicalDevice adapter, uint32_t family, const char* extensions, size_t extension_bytes, uint32_t int8,
    uint32_t rays, int32_t* result) {
    const char* names[MAX_NAMES];
    float priority = 1.0f;
    VkPhysicalDeviceRayQueryFeaturesKHR queries = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_QUERY_FEATURES_KHR, .rayQuery = VK_TRUE };
    VkPhysicalDeviceAccelerationStructureFeaturesKHR structures = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR, .pNext = &queries,
        .accelerationStructure = VK_TRUE };
    VkPhysicalDeviceImageRobustnessFeatures robust = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_IMAGE_ROBUSTNESS_FEATURES, .pNext = rays ? &structures : NULL,
        .robustImageAccess = VK_TRUE };
    VkPhysicalDeviceDynamicRenderingFeatures dynamic = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_DYNAMIC_RENDERING_FEATURES, .pNext = &robust, .dynamicRendering = VK_TRUE };
    VkPhysicalDeviceVulkan12Features v12 = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES, .pNext = &dynamic,
        .timelineSemaphore = VK_TRUE, .shaderInt8 = int8, .bufferDeviceAddress = rays };
    VkPhysicalDeviceFeatures features = { .robustBufferAccess = VK_TRUE, .independentBlend = VK_TRUE, .samplerAnisotropy = VK_TRUE,
        .fullDrawIndexUint32 = VK_TRUE };
    VkDeviceQueueCreateInfo queue = { .sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO, .queueFamilyIndex = family, .queueCount = 1, .pQueuePriorities = &priority };
    VkDeviceCreateInfo info = { .sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO, .pNext = &v12, .queueCreateInfoCount = 1, .pQueueCreateInfos = &queue,
        .enabledExtensionCount = split(extensions, extension_bytes, names), .ppEnabledExtensionNames = names, .pEnabledFeatures = &features };
    VkDevice made = NULL;
    *result = t->CreateDevice(adapter, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_device(const Table* t, VkDevice d) { t->DestroyDevice(d, NULL); }
int32_t bgame_vk_wait_idle(const Table* t, VkDevice d) { return t->DeviceWaitIdle(d); }
VkQueue bgame_vk_queue(const Table* t, VkDevice d, uint32_t family) { VkQueue q = NULL; t->GetDeviceQueue(d, family, 0, &q); return q; }

// --- Semaphores and submissions ----------------------------------------------------------------

VkSemaphore bgame_vk_create_semaphore(const Table* t, VkDevice d, uint32_t type, int32_t* result) {
    VkSemaphore made = VK_NULL_HANDLE;
    VkSemaphoreTypeCreateInfo kind = { .sType = VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO, .semaphoreType = type };
    VkSemaphoreCreateInfo info = { .sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO, .pNext = &kind };
    *result = t->CreateSemaphore(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_semaphore(const Table* t, VkDevice d, VkSemaphore s) { t->DestroySemaphore(d, s, NULL); }
int32_t bgame_vk_semaphore_value(const Table* t, VkDevice d, VkSemaphore s, uint64_t* value) { return t->GetSemaphoreCounterValue(d, s, value); }
int32_t bgame_vk_wait_semaphore(const Table* t, VkDevice d, VkSemaphore s, uint64_t value, uint64_t nanoseconds) {
    VkSemaphoreWaitInfo info = { .sType = VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO, .semaphoreCount = 1, .pSemaphores = &s, .pValues = &value };
    return t->WaitSemaphores(d, &info, nanoseconds);
}
// Each of `cmd`, `wait` and `signal` may be NULL. `signal` gets `value` if it is a timeline; a binary one ignores it.
int32_t bgame_vk_queue_submit(const Table* t, VkQueue queue, VkCommandBuffer cmd, VkSemaphore wait, uint32_t wait_stages, VkSemaphore signal, uint64_t value) {
    uint64_t unused = 0;
    VkTimelineSemaphoreSubmitInfo values = { .sType = VK_STRUCTURE_TYPE_TIMELINE_SEMAPHORE_SUBMIT_INFO, .waitSemaphoreValueCount = wait != NULL,
        .pWaitSemaphoreValues = &unused, .signalSemaphoreValueCount = signal != NULL, .pSignalSemaphoreValues = &value };
    VkSubmitInfo info = { .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .pNext = &values, .waitSemaphoreCount = wait != NULL, .pWaitSemaphores = &wait,
        .pWaitDstStageMask = &wait_stages, .commandBufferCount = cmd != NULL, .pCommandBuffers = &cmd,
        .signalSemaphoreCount = signal != NULL, .pSignalSemaphores = &signal };
    return t->QueueSubmit(queue, 1, &info, VK_NULL_HANDLE);
}

// --- Memory ------------------------------------------------------------------------------------

// `addresses`: buffers in it may be asked for theirs.
VkDeviceMemory bgame_vk_allocate(const Table* t, VkDevice d, uint64_t size, uint32_t type, uint32_t addresses, int32_t* result) {
    VkDeviceMemory made = VK_NULL_HANDLE;
    VkMemoryAllocateFlagsInfo flags = { .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_FLAGS_INFO, .flags = VK_MEMORY_ALLOCATE_DEVICE_ADDRESS_BIT };
    VkMemoryAllocateInfo info = { .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, .pNext = addresses ? &flags : NULL, .allocationSize = size, .memoryTypeIndex = type };
    *result = t->AllocateMemory(d, &info, NULL, &made);
    return made;
}
void bgame_vk_free(const Table* t, VkDevice d, VkDeviceMemory m) { t->FreeMemory(d, m, NULL); }
// All of it, until it is freed.
void* bgame_vk_map(const Table* t, VkDevice d, VkDeviceMemory m, int32_t* result) {
    void* at = NULL;
    *result = t->MapMemory(d, m, 0, VK_WHOLE_SIZE, 0, &at);
    return at;
}
// Whoever calls these three has compared the place with the size of what is mapped.
void bgame_vk_put(uint8_t* mapped, uint64_t offset, const uint8_t* bytes, size_t n) { memcpy(mapped + offset, bytes, n); }
void bgame_vk_take(const uint8_t* mapped, uint64_t offset, uint8_t* out, size_t n) { memcpy(out, mapped + offset, n); }
void bgame_vk_zero(uint8_t* mapped, uint64_t offset, uint64_t size) { memset(mapped + offset, 0, size); }

typedef struct { uint64_t size, align; uint32_t types; } Needs;

VkBuffer bgame_vk_create_buffer(const Table* t, VkDevice d, uint64_t size, uint32_t usage, int32_t* result) {
    VkBuffer made = VK_NULL_HANDLE;
    VkBufferCreateInfo info = { .sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO, .size = size, .usage = usage };
    *result = t->CreateBuffer(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_buffer(const Table* t, VkDevice d, VkBuffer b) { t->DestroyBuffer(d, b, NULL); }
void bgame_vk_buffer_needs(const Table* t, VkDevice d, VkBuffer b, Needs* out) {
    VkMemoryRequirements r;
    t->GetBufferMemoryRequirements(d, b, &r);
    *out = (Needs){ r.size, r.alignment, r.memoryTypeBits };
}
int32_t bgame_vk_bind_buffer(const Table* t, VkDevice d, VkBuffer b, VkDeviceMemory m, uint64_t offset) { return t->BindBufferMemory(d, b, m, offset); }

VkImage bgame_vk_create_image(const Table* t, VkDevice d, uint32_t format, uint32_t width, uint32_t height, uint32_t mips, uint32_t layers, uint32_t usage,
    int32_t* result) {
    VkImage made = VK_NULL_HANDLE;
    VkImageCreateInfo info = { .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, .imageType = VK_IMAGE_TYPE_2D, .format = format,
        .extent = { width, height, 1 }, .mipLevels = mips, .arrayLayers = layers, .samples = VK_SAMPLE_COUNT_1_BIT,
        .tiling = VK_IMAGE_TILING_OPTIMAL, .usage = usage };
    *result = t->CreateImage(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_image(const Table* t, VkDevice d, VkImage i) { t->DestroyImage(d, i, NULL); }
void bgame_vk_image_needs(const Table* t, VkDevice d, VkImage i, Needs* out) {
    VkMemoryRequirements r;
    t->GetImageMemoryRequirements(d, i, &r);
    *out = (Needs){ r.size, r.alignment, r.memoryTypeBits };
}
int32_t bgame_vk_bind_image(const Table* t, VkDevice d, VkImage i, VkDeviceMemory m, uint64_t offset) { return t->BindImageMemory(d, i, m, offset); }

typedef struct { uint32_t aspect, mip, mips, layer, layers; } Part;

VkImageView bgame_vk_create_view(const Table* t, VkDevice d, VkImage image, uint32_t type, uint32_t format, const Part* part, int32_t* result) {
    VkImageView made = VK_NULL_HANDLE;
    VkImageViewCreateInfo info = { .sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO, .image = image, .viewType = type, .format = format,
        .subresourceRange = { part->aspect, part->mip, part->mips, part->layer, part->layers } };
    *result = t->CreateImageView(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_view(const Table* t, VkDevice d, VkImageView v) { t->DestroyImageView(d, v, NULL); }

typedef struct { uint32_t mag, min, mip, address_u, address_v, compares, compare; float lod_min, lod_max, anisotropy; } SamplerInfo;

VkSampler bgame_vk_create_sampler(const Table* t, VkDevice d, const SamplerInfo* s, int32_t* result) {
    VkSampler made = VK_NULL_HANDLE;
    VkSamplerCreateInfo info = { .sType = VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO, .magFilter = s->mag, .minFilter = s->min, .mipmapMode = s->mip,
        .addressModeU = s->address_u, .addressModeV = s->address_v, .addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
        .anisotropyEnable = s->anisotropy > 1.0f, .maxAnisotropy = s->anisotropy, .compareEnable = s->compares, .compareOp = s->compare,
        .minLod = s->lod_min, .maxLod = s->lod_max };
    *result = t->CreateSampler(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_sampler(const Table* t, VkDevice d, VkSampler s) { t->DestroySampler(d, s, NULL); }

// --- Rays --------------------------------------------------------------------------------------

VkDeviceAddress bgame_vk_buffer_address(const Table* t, VkDevice d, VkBuffer b) {
    VkBufferDeviceAddressInfo info = { .sType = VK_STRUCTURE_TYPE_BUFFER_DEVICE_ADDRESS_INFO, .buffer = b };
    return t->GetBufferDeviceAddress(d, &info);
}

// One mesh or one scene. `data` has the corners or the instances.
typedef struct {
    uint32_t type, flags, mode, count, index_type, max_vertex;
    uint64_t stride;
    VkDeviceAddress data, indices, scratch;
    VkAccelerationStructureKHR from, to;
} RayBuildInfo;
typedef struct { uint64_t size, build, refit; } RaySizes;

static VkAccelerationStructureGeometryKHR ray_geometry(const RayBuildInfo* b) {
    VkAccelerationStructureGeometryKHR g = { .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR };
    if (b->type == VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR) {
        g.geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR;
        g.geometry.instances = (VkAccelerationStructureGeometryInstancesDataKHR){ .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR,
            .data.deviceAddress = b->data };
    } else {
        g.geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR;
        g.flags = VK_GEOMETRY_OPAQUE_BIT_KHR;
        g.geometry.triangles = (VkAccelerationStructureGeometryTrianglesDataKHR){ .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR,
            .vertexFormat = VK_FORMAT_R32G32B32_SFLOAT, .vertexData.deviceAddress = b->data, .vertexStride = b->stride, .maxVertex = b->max_vertex,
            .indexType = b->index_type, .indexData.deviceAddress = b->indices };
    }
    return g;
}
static VkAccelerationStructureBuildGeometryInfoKHR ray_build(const RayBuildInfo* b, const VkAccelerationStructureGeometryKHR* g) {
    return (VkAccelerationStructureBuildGeometryInfoKHR){ .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR, .type = b->type, .flags = b->flags,
        .mode = b->mode, .srcAccelerationStructure = b->from, .dstAccelerationStructure = b->to, .geometryCount = 1, .pGeometries = g,
        .scratchData.deviceAddress = b->scratch };
}
// With at most `count` triangles or instances.
void bgame_vk_ray_sizes(const Table* t, VkDevice d, const RayBuildInfo* b, RaySizes* out) {
    VkAccelerationStructureGeometryKHR g = ray_geometry(b);
    VkAccelerationStructureBuildGeometryInfoKHR info = ray_build(b, &g);
    VkAccelerationStructureBuildSizesInfoKHR s = { .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR };
    t->GetAccelerationStructureBuildSizesKHR(d, VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR, &info, &b->count, &s);
    *out = (RaySizes){ s.accelerationStructureSize, s.buildScratchSize, s.updateScratchSize };
}
// At the start of `b`, with an address of its own.
VkAccelerationStructureKHR bgame_vk_create_ray(const Table* t, VkDevice d, VkBuffer b, uint64_t size, uint32_t type, int32_t* result) {
    VkAccelerationStructureKHR made = VK_NULL_HANDLE;
    VkAccelerationStructureCreateInfoKHR info = { .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR, .buffer = b, .size = size, .type = type };
    *result = t->CreateAccelerationStructureKHR(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_ray(const Table* t, VkDevice d, VkAccelerationStructureKHR a) { t->DestroyAccelerationStructureKHR(d, a, NULL); }
VkDeviceAddress bgame_vk_ray_address(const Table* t, VkDevice d, VkAccelerationStructureKHR a) {
    VkAccelerationStructureDeviceAddressInfoKHR info = { .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR, .accelerationStructure = a };
    return t->GetAccelerationStructureDeviceAddressKHR(d, &info);
}
// All beside each other. Whoever calls it has no more than `MAX_BUILDS`.
enum { MAX_BUILDS = 64 };
void bgame_vk_cmd_build_rays(const Table* t, VkCommandBuffer c, const RayBuildInfo* b, size_t n) {
    VkAccelerationStructureGeometryKHR g[MAX_BUILDS];
    VkAccelerationStructureBuildGeometryInfoKHR infos[MAX_BUILDS];
    VkAccelerationStructureBuildRangeInfoKHR ranges[MAX_BUILDS];
    const VkAccelerationStructureBuildRangeInfoKHR* each[MAX_BUILDS];
    for (size_t i = 0; i < n && i < MAX_BUILDS; i++) {
        g[i] = ray_geometry(b + i);
        infos[i] = ray_build(b + i, g + i);
        ranges[i] = (VkAccelerationStructureBuildRangeInfoKHR){ .primitiveCount = b[i].count };
        each[i] = ranges + i;
    }
    t->CmdBuildAccelerationStructuresKHR(c, (uint32_t)(n < MAX_BUILDS ? n : MAX_BUILDS), infos, each);
}

// --- Shaders, groups, pipelines ----------------------------------------------------------------

VkShaderModule bgame_vk_create_shader(const Table* t, VkDevice d, const uint32_t* words, size_t n, int32_t* result) {
    VkShaderModule made = VK_NULL_HANDLE;
    VkShaderModuleCreateInfo info = { .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO, .codeSize = n * 4, .pCode = words };
    *result = t->CreateShaderModule(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_shader(const Table* t, VkDevice d, VkShaderModule s) { t->DestroyShaderModule(d, s, NULL); }

VkDescriptorSetLayout bgame_vk_create_set_layout(const Table* t, VkDevice d, const VkDescriptorSetLayoutBinding* bindings, size_t n, int32_t* result) {
    VkDescriptorSetLayout made = VK_NULL_HANDLE;
    VkDescriptorSetLayoutCreateInfo info = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO, .bindingCount = (uint32_t)n, .pBindings = bindings };
    *result = t->CreateDescriptorSetLayout(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_set_layout(const Table* t, VkDevice d, VkDescriptorSetLayout l) { t->DestroyDescriptorSetLayout(d, l, NULL); }

VkDescriptorPool bgame_vk_create_set_pool(const Table* t, VkDevice d, uint32_t sets, const VkDescriptorPoolSize* sizes, size_t n, int32_t* result) {
    VkDescriptorPool made = VK_NULL_HANDLE;
    VkDescriptorPoolCreateInfo info = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO, .flags = VK_DESCRIPTOR_POOL_CREATE_FREE_DESCRIPTOR_SET_BIT,
        .maxSets = sets, .poolSizeCount = (uint32_t)n, .pPoolSizes = sizes };
    *result = t->CreateDescriptorPool(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_set_pool(const Table* t, VkDevice d, VkDescriptorPool p) { t->DestroyDescriptorPool(d, p, NULL); }
VkDescriptorSet bgame_vk_allocate_set(const Table* t, VkDevice d, VkDescriptorPool pool, VkDescriptorSetLayout layout, int32_t* result) {
    VkDescriptorSet made = VK_NULL_HANDLE;
    VkDescriptorSetAllocateInfo info = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO, .descriptorPool = pool, .descriptorSetCount = 1, .pSetLayouts = &layout };
    *result = t->AllocateDescriptorSets(d, &info, &made);
    return made;
}
int32_t bgame_vk_free_set(const Table* t, VkDevice d, VkDescriptorPool pool, VkDescriptorSet set) { return t->FreeDescriptorSets(d, pool, 1, &set); }
void bgame_vk_set_buffer(const Table* t, VkDevice d, VkDescriptorSet set, uint32_t binding, uint32_t type, VkBuffer buffer, uint64_t offset, uint64_t size) {
    VkDescriptorBufferInfo what = { buffer, offset, size };
    VkWriteDescriptorSet write = { .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET, .dstSet = set, .dstBinding = binding, .descriptorCount = 1,
        .descriptorType = type, .pBufferInfo = &what };
    t->UpdateDescriptorSets(d, 1, &write, 0, NULL);
}
// A view or a sampler: the other one is NULL.
void bgame_vk_set_image(const Table* t, VkDevice d, VkDescriptorSet set, uint32_t binding, uint32_t type, VkImageView view, uint32_t layout, VkSampler sampler) {
    VkDescriptorImageInfo what = { sampler, view, layout };
    VkWriteDescriptorSet write = { .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET, .dstSet = set, .dstBinding = binding, .descriptorCount = 1,
        .descriptorType = type, .pImageInfo = &what };
    t->UpdateDescriptorSets(d, 1, &write, 0, NULL);
}

void bgame_vk_set_ray(const Table* t, VkDevice d, VkDescriptorSet set, uint32_t binding, VkAccelerationStructureKHR scene) {
    VkWriteDescriptorSetAccelerationStructureKHR what = { .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR,
        .accelerationStructureCount = 1, .pAccelerationStructures = &scene };
    VkWriteDescriptorSet write = { .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET, .pNext = &what, .dstSet = set, .dstBinding = binding, .descriptorCount = 1,
        .descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR };
    t->UpdateDescriptorSets(d, 1, &write, 0, NULL);
}

VkPipelineLayout bgame_vk_create_pipeline_layout(const Table* t, VkDevice d, const VkDescriptorSetLayout* sets, size_t n, int32_t* result) {
    VkPipelineLayout made = VK_NULL_HANDLE;
    VkPipelineLayoutCreateInfo info = { .sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO, .setLayoutCount = (uint32_t)n, .pSetLayouts = sets };
    *result = t->CreatePipelineLayout(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_pipeline_layout(const Table* t, VkDevice d, VkPipelineLayout l) { t->DestroyPipelineLayout(d, l, NULL); }
VkPipelineCache bgame_vk_create_cache(const Table* t, VkDevice d, int32_t* result) {
    VkPipelineCache made = VK_NULL_HANDLE;
    VkPipelineCacheCreateInfo info = { .sType = VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO };
    *result = t->CreatePipelineCache(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_cache(const Table* t, VkDevice d, VkPipelineCache c) { t->DestroyPipelineCache(d, c, NULL); }

typedef struct {
    uint32_t topology, cull, front, depth_format, depth_test, depth_write, depth_compare, depth_bias;
    float bias, bias_slope;
} DrawState;

// `fragment` may be NULL. The names end with a zero.
VkPipeline bgame_vk_create_render_pipeline(const Table* t, VkDevice d, VkPipelineCache cache, VkPipelineLayout layout,
    VkShaderModule vertex, const char* vertex_name, VkShaderModule fragment, const char* fragment_name, const DrawState* s,
    const VkVertexInputBindingDescription* buffers, size_t buffer_count, const VkVertexInputAttributeDescription* attributes, size_t attribute_count,
    const VkFormat* formats, size_t format_count, const VkPipelineColorBlendAttachmentState* blends, size_t blend_count, int32_t* result) {
    VkPipelineShaderStageCreateInfo stages[2] = {
        { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage = VK_SHADER_STAGE_VERTEX_BIT, .module = vertex, .pName = vertex_name },
        { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage = VK_SHADER_STAGE_FRAGMENT_BIT, .module = fragment, .pName = fragment_name } };
    VkPipelineVertexInputStateCreateInfo input = { .sType = VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO,
        .vertexBindingDescriptionCount = (uint32_t)buffer_count, .pVertexBindingDescriptions = buffers,
        .vertexAttributeDescriptionCount = (uint32_t)attribute_count, .pVertexAttributeDescriptions = attributes };
    VkPipelineInputAssemblyStateCreateInfo assembly = { .sType = VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO, .topology = s->topology };
    VkPipelineViewportStateCreateInfo viewport = { .sType = VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO, .viewportCount = 1, .scissorCount = 1 };
    VkPipelineRasterizationStateCreateInfo raster = { .sType = VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO, .polygonMode = VK_POLYGON_MODE_FILL,
        .cullMode = s->cull, .frontFace = s->front, .depthBiasEnable = s->depth_bias, .depthBiasConstantFactor = s->bias, .depthBiasSlopeFactor = s->bias_slope,
        .lineWidth = 1.0f };
    VkPipelineMultisampleStateCreateInfo samples = { .sType = VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO, .rasterizationSamples = VK_SAMPLE_COUNT_1_BIT };
    VkPipelineDepthStencilStateCreateInfo depth = { .sType = VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO, .depthTestEnable = s->depth_test,
        .depthWriteEnable = s->depth_write, .depthCompareOp = s->depth_compare };
    VkPipelineColorBlendStateCreateInfo blend = { .sType = VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO, .attachmentCount = (uint32_t)blend_count, .pAttachments = blends };
    VkDynamicState moving[2] = { VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR };
    VkPipelineDynamicStateCreateInfo dynamic = { .sType = VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO, .dynamicStateCount = 2, .pDynamicStates = moving };
    VkPipelineRenderingCreateInfo targets = { .sType = VK_STRUCTURE_TYPE_PIPELINE_RENDERING_CREATE_INFO, .colorAttachmentCount = (uint32_t)format_count,
        .pColorAttachmentFormats = formats, .depthAttachmentFormat = s->depth_format };
    VkGraphicsPipelineCreateInfo info = { .sType = VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO, .pNext = &targets, .stageCount = fragment ? 2 : 1, .pStages = stages,
        .pVertexInputState = &input, .pInputAssemblyState = &assembly, .pViewportState = &viewport, .pRasterizationState = &raster, .pMultisampleState = &samples,
        .pDepthStencilState = &depth, .pColorBlendState = &blend, .pDynamicState = &dynamic, .layout = layout, .basePipelineIndex = -1 };
    VkPipeline made = VK_NULL_HANDLE;
    *result = t->CreateGraphicsPipelines(d, cache, 1, &info, NULL, &made);
    return made;
}
VkPipeline bgame_vk_create_compute_pipeline(const Table* t, VkDevice d, VkPipelineCache cache, VkPipelineLayout layout, VkShaderModule module, const char* name, int32_t* result) {
    VkComputePipelineCreateInfo info = { .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO, .layout = layout, .basePipelineIndex = -1,
        .stage = { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage = VK_SHADER_STAGE_COMPUTE_BIT, .module = module, .pName = name } };
    VkPipeline made = VK_NULL_HANDLE;
    *result = t->CreateComputePipelines(d, cache, 1, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_pipeline(const Table* t, VkDevice d, VkPipeline p) { t->DestroyPipeline(d, p, NULL); }

// --- Time --------------------------------------------------------------------------------------

VkQueryPool bgame_vk_create_queries(const Table* t, VkDevice d, uint32_t count, int32_t* result) {
    VkQueryPool made = VK_NULL_HANDLE;
    VkQueryPoolCreateInfo info = { .sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO, .queryType = VK_QUERY_TYPE_TIMESTAMP, .queryCount = count };
    *result = t->CreateQueryPool(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_queries(const Table* t, VkDevice d, VkQueryPool q) { t->DestroyQueryPool(d, q, NULL); }
int32_t bgame_vk_read_query(const Table* t, VkDevice d, VkQueryPool q, uint32_t at, uint64_t* ticks) {
    return t->GetQueryPoolResults(d, q, at, 1, sizeof *ticks, ticks, sizeof *ticks, VK_QUERY_RESULT_64_BIT);
}

// --- Recording ---------------------------------------------------------------------------------

VkCommandPool bgame_vk_create_command_pool(const Table* t, VkDevice d, uint32_t family, int32_t* result) {
    VkCommandPool made = VK_NULL_HANDLE;
    VkCommandPoolCreateInfo info = { .sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO, .flags = VK_COMMAND_POOL_CREATE_TRANSIENT_BIT, .queueFamilyIndex = family };
    *result = t->CreateCommandPool(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_command_pool(const Table* t, VkDevice d, VkCommandPool p) { t->DestroyCommandPool(d, p, NULL); }
int32_t bgame_vk_reset_command_pool(const Table* t, VkDevice d, VkCommandPool p) { return t->ResetCommandPool(d, p, 0); }
VkCommandBuffer bgame_vk_allocate_commands(const Table* t, VkDevice d, VkCommandPool p, int32_t* result) {
    VkCommandBuffer made = NULL;
    VkCommandBufferAllocateInfo info = { .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO, .commandPool = p, .commandBufferCount = 1 };
    *result = t->AllocateCommandBuffers(d, &info, &made);
    return made;
}
int32_t bgame_vk_begin(const Table* t, VkCommandBuffer c) {
    VkCommandBufferBeginInfo info = { .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO, .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT };
    return t->BeginCommandBuffer(c, &info);
}
int32_t bgame_vk_end(const Table* t, VkCommandBuffer c) { return t->EndCommandBuffer(c); }

void bgame_vk_cmd_barrier(const Table* t, VkCommandBuffer c, uint32_t from_stages, uint32_t to_stages, uint32_t from_access, uint32_t to_access,
    const VkImageMemoryBarrier* images, size_t n) {
    VkMemoryBarrier all = { .sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER, .srcAccessMask = from_access, .dstAccessMask = to_access };
    t->CmdPipelineBarrier(c, from_stages, to_stages, 0, 1, &all, 0, NULL, (uint32_t)n, images);
}
void bgame_vk_cmd_begin_rendering(const Table* t, VkCommandBuffer c, uint32_t width, uint32_t height, const VkRenderingAttachmentInfo* colors, size_t color_count,
    const VkRenderingAttachmentInfo* depth, size_t depth_count) {
    VkRenderingInfo info = { .sType = VK_STRUCTURE_TYPE_RENDERING_INFO, .renderArea = { .extent = { width, height } }, .layerCount = 1,
        .colorAttachmentCount = (uint32_t)color_count, .pColorAttachments = colors, .pDepthAttachment = depth_count ? depth : NULL };
    t->CmdBeginRendering(c, &info);
}
void bgame_vk_cmd_end_rendering(const Table* t, VkCommandBuffer c) { t->CmdEndRendering(c); }
void bgame_vk_cmd_pipeline(const Table* t, VkCommandBuffer c, uint32_t point, VkPipeline p) { t->CmdBindPipeline(c, point, p); }
void bgame_vk_cmd_set(const Table* t, VkCommandBuffer c, uint32_t point, VkPipelineLayout layout, uint32_t index, VkDescriptorSet set, const uint32_t* offsets, size_t n) {
    t->CmdBindDescriptorSets(c, point, layout, index, 1, &set, (uint32_t)n, offsets);
}
void bgame_vk_cmd_vertex_buffer(const Table* t, VkCommandBuffer c, uint32_t slot, VkBuffer b, uint64_t offset) { t->CmdBindVertexBuffers(c, slot, 1, &b, &offset); }
void bgame_vk_cmd_index_buffer(const Table* t, VkCommandBuffer c, VkBuffer b, uint64_t offset, uint32_t type) { t->CmdBindIndexBuffer(c, b, offset, type); }
void bgame_vk_cmd_viewport(const Table* t, VkCommandBuffer c, float x, float y, float width, float height) {
    VkViewport v = { x, y, width, height, 0.0f, 1.0f };
    t->CmdSetViewport(c, 0, 1, &v);
}
void bgame_vk_cmd_scissor(const Table* t, VkCommandBuffer c, uint32_t x, uint32_t y, uint32_t width, uint32_t height) {
    VkRect2D r = { { (int32_t)x, (int32_t)y }, { width, height } };
    t->CmdSetScissor(c, 0, 1, &r);
}
void bgame_vk_cmd_draw(const Table* t, VkCommandBuffer c, uint32_t vertices, uint32_t instances, uint32_t first_vertex, uint32_t first_instance) {
    t->CmdDraw(c, vertices, instances, first_vertex, first_instance);
}
void bgame_vk_cmd_draw_indexed(const Table* t, VkCommandBuffer c, uint32_t indices, uint32_t instances, uint32_t first_index, int32_t base_vertex, uint32_t first_instance) {
    t->CmdDrawIndexed(c, indices, instances, first_index, base_vertex, first_instance);
}
void bgame_vk_cmd_draw_indirect(const Table* t, VkCommandBuffer c, VkBuffer b, uint64_t offset) { t->CmdDrawIndirect(c, b, offset, 1, 0); }
void bgame_vk_cmd_draw_indexed_indirect(const Table* t, VkCommandBuffer c, VkBuffer b, uint64_t offset) { t->CmdDrawIndexedIndirect(c, b, offset, 1, 0); }
void bgame_vk_cmd_dispatch(const Table* t, VkCommandBuffer c, uint32_t x, uint32_t y, uint32_t z) { t->CmdDispatch(c, x, y, z); }
void bgame_vk_cmd_dispatch_indirect(const Table* t, VkCommandBuffer c, VkBuffer b, uint64_t offset) { t->CmdDispatchIndirect(c, b, offset); }
void bgame_vk_cmd_fill(const Table* t, VkCommandBuffer c, VkBuffer b, uint64_t offset, uint64_t size) { t->CmdFillBuffer(c, b, offset, size, 0); }
void bgame_vk_cmd_copy_buffer(const Table* t, VkCommandBuffer c, VkBuffer from, uint64_t from_offset, VkBuffer to, uint64_t to_offset, uint64_t size) {
    VkBufferCopy r = { from_offset, to_offset, size };
    t->CmdCopyBuffer(c, from, to, 1, &r);
}

typedef struct { uint32_t aspect, mip, layer, x, y; } Spot;

void bgame_vk_cmd_copy_image(const Table* t, VkCommandBuffer c, VkImage from, const Spot* a, VkImage to, const Spot* b, uint32_t width, uint32_t height) {
    VkImageCopy r = { .srcSubresource = { a->aspect, a->mip, a->layer, 1 }, .srcOffset = { (int32_t)a->x, (int32_t)a->y, 0 },
        .dstSubresource = { b->aspect, b->mip, b->layer, 1 }, .dstOffset = { (int32_t)b->x, (int32_t)b->y, 0 }, .extent = { width, height, 1 } };
    t->CmdCopyImage(c, from, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, to, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &r);
}
static VkBufferImageCopy rows(uint64_t offset, uint32_t row, const Spot* s, uint32_t width, uint32_t height) {
    return (VkBufferImageCopy){ .bufferOffset = offset, .bufferRowLength = row, .imageSubresource = { s->aspect, s->mip, s->layer, 1 },
        .imageOffset = { (int32_t)s->x, (int32_t)s->y, 0 }, .imageExtent = { width, height, 1 } };
}
// `row`: pixels from one row to the next in the buffer.
void bgame_vk_cmd_buffer_to_image(const Table* t, VkCommandBuffer c, VkBuffer from, uint64_t offset, uint32_t row, VkImage to, const Spot* at, uint32_t width, uint32_t height) {
    VkBufferImageCopy r = rows(offset, row, at, width, height);
    t->CmdCopyBufferToImage(c, from, to, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &r);
}
void bgame_vk_cmd_image_to_buffer(const Table* t, VkCommandBuffer c, VkImage from, const Spot* at, VkBuffer to, uint64_t offset, uint32_t row, uint32_t width, uint32_t height) {
    VkBufferImageCopy r = rows(offset, row, at, width, height);
    t->CmdCopyImageToBuffer(c, from, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, to, 1, &r);
}
void bgame_vk_cmd_clear_color(const Table* t, VkCommandBuffer c, VkImage i, const Part* p) {
    VkClearColorValue zero = { .uint32 = { 0, 0, 0, 0 } };
    VkImageSubresourceRange all = { p->aspect, p->mip, p->mips, p->layer, p->layers };
    t->CmdClearColorImage(c, i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, &zero, 1, &all);
}
void bgame_vk_cmd_clear_depth(const Table* t, VkCommandBuffer c, VkImage i, const Part* p) {
    VkClearDepthStencilValue zero = { 0.0f, 0 };
    VkImageSubresourceRange all = { p->aspect, p->mip, p->mips, p->layer, p->layers };
    t->CmdClearDepthStencilImage(c, i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, &zero, 1, &all);
}
void bgame_vk_cmd_reset_query(const Table* t, VkCommandBuffer c, VkQueryPool q, uint32_t at) { t->CmdResetQueryPool(c, q, at, 1); }
void bgame_vk_cmd_timestamp(const Table* t, VkCommandBuffer c, uint32_t stage, VkQueryPool q, uint32_t at) { t->CmdWriteTimestamp(c, stage, q, at); }

// --- The window's pictures ---------------------------------------------------------------------

int32_t bgame_vk_surface_support(const Table* t, VkPhysicalDevice adapter, uint32_t family, VkSurfaceKHR surface, uint32_t* yes) {
    return t->GetPhysicalDeviceSurfaceSupportKHR(adapter, family, surface, yes);
}

typedef struct { uint32_t min_images, max_images, width, height, min_width, min_height, max_width, max_height, transform, alphas; } SurfaceCaps;

int32_t bgame_vk_surface_caps(const Table* t, VkPhysicalDevice adapter, VkSurfaceKHR surface, SurfaceCaps* out) {
    VkSurfaceCapabilitiesKHR c = { 0 };
    int32_t result = t->GetPhysicalDeviceSurfaceCapabilitiesKHR(adapter, surface, &c);
    *out = (SurfaceCaps){ c.minImageCount, c.maxImageCount, c.currentExtent.width, c.currentExtent.height, c.minImageExtent.width, c.minImageExtent.height,
        c.maxImageExtent.width, c.maxImageExtent.height, c.currentTransform, c.supportedCompositeAlpha };
    return result;
}
int32_t bgame_vk_surface_formats(const Table* t, VkPhysicalDevice adapter, VkSurfaceKHR surface, uint32_t* count, VkSurfaceFormatKHR* out, size_t n) {
    *count = (uint32_t)n;
    return t->GetPhysicalDeviceSurfaceFormatsKHR(adapter, surface, count, n ? out : NULL);
}
int32_t bgame_vk_present_modes(const Table* t, VkPhysicalDevice adapter, VkSurfaceKHR surface, uint32_t* count, VkPresentModeKHR* out, size_t n) {
    *count = (uint32_t)n;
    return t->GetPhysicalDeviceSurfacePresentModesKHR(adapter, surface, count, n ? out : NULL);
}

typedef struct { uint32_t images, format, width, height, transform, alpha, mode; } SwapchainInfo;

VkSwapchainKHR bgame_vk_create_swapchain(const Table* t, VkDevice d, VkSurfaceKHR surface, const SwapchainInfo* s, VkSwapchainKHR old, int32_t* result) {
    VkSwapchainKHR made = VK_NULL_HANDLE;
    VkSwapchainCreateInfoKHR info = { .sType = VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR, .surface = surface, .minImageCount = s->images, .imageFormat = s->format,
        .imageColorSpace = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR, .imageExtent = { s->width, s->height }, .imageArrayLayers = 1,
        .imageUsage = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT, .preTransform = s->transform, .compositeAlpha = s->alpha, .presentMode = s->mode, .clipped = VK_TRUE,
        .oldSwapchain = old };
    *result = t->CreateSwapchainKHR(d, &info, NULL, &made);
    return made;
}
void bgame_vk_destroy_swapchain(const Table* t, VkDevice d, VkSwapchainKHR s) { t->DestroySwapchainKHR(d, s, NULL); }
VkImage bgame_vk_swapchain_image(const Table* t, VkDevice d, VkSwapchainKHR s, uint32_t at, int32_t* result) {
    VkImage all[MAX_IMAGES];
    uint32_t count = MAX_IMAGES;
    *result = t->GetSwapchainImagesKHR(d, s, &count, all);
    return *result >= 0 && at < count ? all[at] : VK_NULL_HANDLE;
}
int32_t bgame_vk_acquire(const Table* t, VkDevice d, VkSwapchainKHR s, uint64_t nanoseconds, VkSemaphore ready, uint32_t* image) {
    return t->AcquireNextImageKHR(d, s, nanoseconds, ready, VK_NULL_HANDLE, image);
}
int32_t bgame_vk_present(const Table* t, VkQueue queue, VkSwapchainKHR s, uint32_t image, VkSemaphore wait) {
    VkPresentInfoKHR info = { .sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR, .waitSemaphoreCount = 1, .pWaitSemaphores = &wait, .swapchainCount = 1, .pSwapchains = &s,
        .pImageIndices = &image };
    return t->QueuePresentKHR(queue, &info);
}
