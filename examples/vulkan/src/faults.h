#pragma once
#include <stddef.h>
#include <stdint.h>

typedef void (*Any)(void);
#if defined(_WIN32)
  #define CALL __stdcall
#else
  #define CALL
#endif
typedef Any(CALL* Loader)(void* instance, const char* name);

Loader through_faults(Loader real);
void faults_reset(uint32_t at, int32_t error);
