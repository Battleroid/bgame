// An instance of Vulkan with the extensions for a window, as bgame_vulkan makes one. Needs Vulkan's headers.
#include <vulkan/vulkan_core.h>

VkInstance look_instance(PFN_vkGetInstanceProcAddr loader, const char* first, const char* second) {
  PFN_vkCreateInstance create = (PFN_vkCreateInstance)loader(NULL, "vkCreateInstance");
  VkApplicationInfo app = {.sType = VK_STRUCTURE_TYPE_APPLICATION_INFO, .apiVersion = VK_API_VERSION_1_1};
  VkInstanceCreateInfo info = {.sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, .pApplicationInfo = &app,
                               .enabledExtensionCount = 2, .ppEnabledExtensionNames = (const char*[]){first, second}};
  VkInstance instance = NULL;
  return create && create(&info, NULL, &instance) == VK_SUCCESS ? instance : NULL;
}

// How large the first card says the window is, which only works with a right surface. Then both are gone.
int look_instance_end(PFN_vkGetInstanceProcAddr loader, VkInstance instance, VkSurfaceKHR surface, uint32_t* width, uint32_t* height) {
#define GET(name) PFN_##name name = (PFN_##name)loader(instance, #name)
  GET(vkEnumeratePhysicalDevices); GET(vkGetPhysicalDeviceSurfaceSupportKHR); GET(vkGetPhysicalDeviceSurfaceCapabilitiesKHR);
  GET(vkDestroySurfaceKHR); GET(vkDestroyInstance);
  uint32_t count = 1;
  VkPhysicalDevice card = NULL;
  vkEnumeratePhysicalDevices(instance, &count, &card);
  VkBool32 presents = VK_FALSE;
  VkSurfaceCapabilitiesKHR c = {0};
  int ok = card && vkGetPhysicalDeviceSurfaceSupportKHR(card, 0, surface, &presents) == VK_SUCCESS && presents &&
           vkGetPhysicalDeviceSurfaceCapabilitiesKHR(card, surface, &c) == VK_SUCCESS;
  *width = c.currentExtent.width;
  *height = c.currentExtent.height;
  vkDestroySurfaceKHR(instance, surface, NULL);
  vkDestroyInstance(instance, NULL);
  return ok;
}
