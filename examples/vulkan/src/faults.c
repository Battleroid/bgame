// Stands between the backend and the driver: lets one call fail that wouldn't, and counts what was made and not destroyed.
#include "faults.h"
#include <string.h>

enum { OUT_OF_MEMORY = -2, LOST = -4, SURFACE_LOST = -1000000000, OUT_OF_DATE = -1000001004 };
// Which errors a call can have.
enum { MEMORY = 1, DEVICE = 2, SURFACE = 4, DATE = 8 };

static Loader real_loader, real_device;
static uint32_t calls, wanted, hit, late, pieces, taken, made;
static int32_t error, live;
static const char* where = "";

void faults_reset(uint32_t at, int32_t e) { calls = 0; wanted = at; hit = 0; late = 0; error = e; live = 0; pieces = 0; taken = 0; made = 0; where = ""; }
uint32_t bgame_vkt_failed(void) { return hit; }
// Lists begun for a card that had said it is lost. A submission without one is fine: it frees a semaphore.
uint32_t bgame_vkt_late(void) { return late; }
int32_t bgame_vkt_live(void) { return live; }
// Pieces of the card's memory that are held, and all that were ever asked for.
uint32_t bgame_vkt_pieces(void) { return pieces; }
uint32_t bgame_vkt_taken(void) { return taken; }
// Everything that was ever made.
uint32_t bgame_vkt_made(void) { return made; }
void bgame_vkt_fault_name(char* out, size_t n) { size_t k = strlen(where); memcpy(out, where, k < n ? k : n); }

static int fails(const char* name, int can) {
    int bit = error == OUT_OF_MEMORY ? MEMORY : error == LOST ? DEVICE : error == SURFACE_LOST ? SURFACE : DATE;
    late += hit && error == LOST && strcmp(name, "BeginCommandBuffer") == 0;
    if (!(can & bit) || ++calls != wanted) return 0;
    where = name;
    hit = 1;
    return 1;
}

typedef void* P;
typedef uint64_t U;
// The calls that make something, and further errors that each can have.
#define MAKES(X) X(CreateSwapchainKHR, | SURFACE) X(CreateSemaphore, ) X(CreateBuffer, ) X(CreateImage, ) X(CreateImageView, ) X(CreateSampler, ) X(CreateShaderModule, ) \
    X(CreateDescriptorSetLayout, ) X(CreateDescriptorPool, ) X(CreatePipelineLayout, ) X(CreatePipelineCache, ) X(CreateQueryPool, ) \
    X(CreateCommandPool, ) X(AllocateMemory, ) X(CreateAccelerationStructureKHR, ) X(CreateHeadlessSurfaceEXT, ) X(CreateWin32SurfaceKHR, )
#define DESTROYS(X) X(DestroySemaphore) X(DestroyBuffer) X(DestroyImage) X(DestroyImageView) X(DestroySampler) X(DestroyShaderModule) \
    X(DestroyDescriptorSetLayout) X(DestroyDescriptorPool) X(DestroyPipelineLayout) X(DestroyPipelineCache) X(DestroyQueryPool) \
    X(DestroyCommandPool) X(FreeMemory) X(DestroyAccelerationStructureKHR) X(DestroySurfaceKHR) X(DestroySwapchainKHR) X(DestroyPipeline)
#define ENDS(X) X(DestroyDevice) X(DestroyInstance)
#define PIPELINES(X) X(CreateGraphicsPipelines) X(CreateComputePipelines)
// Others that may fail: what they take, how it is handed on, which errors, and whether they are done all the same: a card that
// says it is lost has stopped, which this one hasn't, and a picture that is refused has been handed over.
#define OTHERS(X) \
    X(BindBufferMemory, (P a, P b, P c, U d), (a, b, c, d), MEMORY, 0) \
    X(BindImageMemory, (P a, P b, P c, U d), (a, b, c, d), MEMORY, 0) \
    X(MapMemory, (P a, P b, U c, U d, uint32_t e, P f), (a, b, c, d, e, f), MEMORY, 0) \
    X(AllocateDescriptorSets, (P a, P b, P c), (a, b, c), MEMORY, 0) \
    X(AllocateCommandBuffers, (P a, P b, P c), (a, b, c), MEMORY, 0) \
    X(ResetCommandPool, (P a, P b, uint32_t c), (a, b, c), MEMORY, 0) \
    X(BeginCommandBuffer, (P a, P b), (a, b), MEMORY, 0) \
    X(EndCommandBuffer, (P a), (a), MEMORY, 0) \
    X(QueueSubmit, (P a, uint32_t b, P c, P d), (a, b, c, d), MEMORY | DEVICE, 0) \
    X(DeviceWaitIdle, (P a), (a), MEMORY | DEVICE, 1) \
    X(WaitSemaphores, (P a, P b, U c), (a, b, c), MEMORY | DEVICE, 0) \
    X(GetQueryPoolResults, (P a, P b, uint32_t c, uint32_t d, size_t e, P f, U g, uint32_t h), (a, b, c, d, e, f, g, h), MEMORY | DEVICE, 1) \
    X(EnumeratePhysicalDevices, (P a, P b, P c), (a, b, c), MEMORY, 0) \
    X(EnumerateDeviceExtensionProperties, (P a, P b, P c, P d), (a, b, c, d), MEMORY, 0) \
    X(GetPhysicalDeviceSurfaceSupportKHR, (P a, uint32_t b, P c, P d), (a, b, c, d), MEMORY | SURFACE, 0) \
    X(GetPhysicalDeviceSurfaceCapabilitiesKHR, (P a, P b, P c), (a, b, c), MEMORY | SURFACE, 0) \
    X(GetPhysicalDeviceSurfaceFormatsKHR, (P a, P b, P c, P d), (a, b, c, d), MEMORY | SURFACE, 0) \
    X(GetPhysicalDeviceSurfacePresentModesKHR, (P a, P b, P c, P d), (a, b, c, d), MEMORY | SURFACE, 0) \
    X(GetSwapchainImagesKHR, (P a, P b, P c, P d), (a, b, c, d), MEMORY, 0) \
    X(QueuePresentKHR, (P a, P b), (a, b), DEVICE | SURFACE | DATE, 1)

#define MAKE(name, more) \
    static int32_t(CALL* real_##name)(P, P, P, P*); \
    static int32_t CALL my_##name(P a, P b, P c, P* out) { \
        if (fails(#name, MEMORY more)) return error; \
        int32_t r = real_##name(a, b, c, out); \
        live += r == 0; \
        made += r == 0; \
        if (r == 0 && strcmp(#name, "AllocateMemory") == 0) { pieces++; taken++; } \
        return r; }
#define DESTROY(name) \
    static void(CALL* real_##name)(P, P, P); \
    static void CALL my_##name(P a, P b, P c) { live -= b != NULL; pieces -= b != NULL && strcmp(#name, "FreeMemory") == 0; real_##name(a, b, c); }
#define END(name) \
    static void(CALL* real_##name)(P, P); \
    static void CALL my_##name(P a, P b) { live -= a != NULL; real_##name(a, b); }
#define PIPELINE(name) \
    static int32_t(CALL* real_##name)(P, P, uint32_t, P, P, P*); \
    static int32_t CALL my_##name(P a, P b, uint32_t c, P d, P e, P* out) { \
        if (fails(#name, MEMORY)) return error; \
        int32_t r = real_##name(a, b, c, d, e, out); \
        live += r == 0; \
        return r; }
#define OTHER(name, takes, gives, can, all_the_same) \
    static int32_t(CALL* real_##name) takes; \
    static int32_t CALL my_##name takes { \
        int no = fails(#name, can); \
        if (no && !all_the_same) return error; \
        int32_t r = real_##name gives; \
        return no ? error : r; }

MAKES(MAKE) DESTROYS(DESTROY) ENDS(END) PIPELINES(PIPELINE) OTHERS(OTHER)

static int32_t(CALL* real_CreateInstance)(P, P, P*);
static int32_t CALL my_CreateInstance(P a, P b, P* out) {
    if (fails("CreateInstance", MEMORY)) return error;
    int32_t r = real_CreateInstance(a, b, out);
    live += r == 0;
    return r;
}

// `robustImageAccess` and the units for rays: whether the backend asked the last device for them, and whether the cards
// pretend not to have them.
typedef struct Info { uint32_t kind; struct Info* next; uint32_t on; } Info;
enum { IMAGE_ROBUSTNESS = 1000335000, RAY_STRUCTURES = 1000150013 };
static uint32_t image_checks, no_image_checks, rays, no_rays;
uint32_t bgame_vkt_image_checks(void) { return image_checks; }
void bgame_vkt_no_image_checks(uint32_t on) { no_image_checks = on; }
uint32_t bgame_vkt_rays(void) { return rays; }
void bgame_vkt_no_rays(uint32_t on) { no_rays = on; }
static Info* find(void* info, uint32_t kind) {
    Info* i = info;
    while (i && i->kind != kind) i = i->next;
    return i;
}
static int32_t(CALL* real_CreateDevice)(P, P, P, P*);
static int32_t CALL my_CreateDevice(P a, P b, P c, P* out) {
    if (fails("CreateDevice", MEMORY)) return error;
    Info *checks = find(b, IMAGE_ROBUSTNESS), *structures = find(b, RAY_STRUCTURES);
    image_checks = checks && checks->on;
    rays = structures && structures->on;
    int32_t r = real_CreateDevice(a, b, c, out);
    live += r == 0;
    return r;
}
static void(CALL* real_GetPhysicalDeviceFeatures2)(P, P);
static void CALL my_GetPhysicalDeviceFeatures2(P a, P b) {
    real_GetPhysicalDeviceFeatures2(a, b);
    Info *checks = find(b, IMAGE_ROBUSTNESS), *structures = find(b, RAY_STRUCTURES);
    if (checks && no_image_checks) checks->on = 0;
    if (structures && no_rays) structures->on = 0;
}

// A card that stands still: from the first look on it never comes further, for whoever asks. It works
// on all the same, so waiting for it ends.
static uint32_t still, looked;
static uint64_t stood;
void bgame_vkt_stand_still(uint32_t on) { still = on; looked = 0; }
static int32_t(CALL* real_GetSemaphoreCounterValue)(P, P, P);
static int32_t CALL my_GetSemaphoreCounterValue(P a, P b, P c) {
    int no = fails("GetSemaphoreCounterValue", MEMORY | DEVICE);
    int32_t r = real_GetSemaphoreCounterValue(a, b, c);
    if (r == 0 && still) {
        if (!looked) { looked = 1; stood = *(uint64_t*)c; }
        *(uint64_t*)c = stood;
    }
    return no ? error : r;
}

// A window that nobody can see: the screen gives no picture back, however long one waits. Adds up those nanoseconds.
static uint32_t hidden;
static uint64_t waited;
void bgame_vkt_hide(uint32_t on) { hidden = on; waited = 0; }
uint64_t bgame_vkt_waited(void) { return waited; }
static int32_t(CALL* real_AcquireNextImageKHR)(P, P, U, P, P, P);
static int32_t CALL my_AcquireNextImageKHR(P a, P b, U timeout, P d, P e, P f) {
    if (fails("AcquireNextImageKHR", MEMORY | DEVICE | SURFACE | DATE)) return error;
    if (hidden) { waited += timeout; return timeout ? 2 : 1; }
    return real_AcquireNextImageKHR(a, b, timeout, d, e, f);
}

static Any CALL device_call(void* device, const char* name);
#define ONE(name, ...) if (strcmp(asked, "vk" #name) == 0) { real_##name = (void*)real; return (Any)my_##name; }
static Any mine(const char* asked, Any real) {
    if (!real) return NULL;
    if (strcmp(asked, "vkGetDeviceProcAddr") == 0) { real_device = (Loader)real; return (Any)device_call; }
    MAKES(ONE) DESTROYS(ONE) ENDS(ONE) PIPELINES(ONE) OTHERS(ONE) ONE(CreateInstance) ONE(CreateDevice) ONE(GetPhysicalDeviceFeatures2) ONE(AcquireNextImageKHR) ONE(GetSemaphoreCounterValue)
    return real;
}
static Any CALL device_call(void* device, const char* name) { return mine(name, real_device(device, name)); }
static Any CALL instance_call(void* instance, const char* name) { return mine(name, real_loader(instance, name)); }
Loader through_faults(Loader real) { real_loader = real; return real ? instance_call : NULL; }
