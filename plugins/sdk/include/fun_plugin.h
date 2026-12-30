#ifndef FUN_PLUGIN_H
#define FUN_PLUGIN_H

#include <stdint.h>

#define FUN_ABI_VERSION 1

#ifdef __cplusplus
extern "C" {
#endif

typedef uint32_t FunPluginHandle;

typedef enum {
    FUN_OK = 0,
    FUN_ERROR = -1,
    FUN_INVALID_PARAMETER = -2,
    FUN_UNSUPPORTED = -3
} FunResult;

/* ABI version */
uint32_t fun_get_abi_version(void);

/* Plugin lifecycle */
FunPluginHandle fun_create(void);

void fun_destroy(
    FunPluginHandle instance
);

/* Audio configuration */
int32_t fun_prepare(
    FunPluginHandle instance,
    float sample_rate,
    uint32_t max_frames,
    uint32_t channels
);

/* Parameter control */
int32_t fun_set_parameter(
    FunPluginHandle instance,
    uint32_t parameter_id,
    float value
);

/* Process audio (interleaved float32 frames in linear memory) */
int32_t fun_process(
    FunPluginHandle instance,
    uint32_t input_ptr,
    uint32_t output_ptr,
    uint32_t frames
);

/* Reset processing state */
void fun_reset(
    FunPluginHandle instance
);

/* Memory allocation */
uint32_t fun_alloc(uint32_t bytes);

void fun_free(
    uint32_t ptr,
    uint32_t bytes
);

#ifdef __cplusplus
}
#endif

#endif /* FUN_PLUGIN_H */
