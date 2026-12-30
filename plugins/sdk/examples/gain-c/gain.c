#include "../../include/fun_plugin.h"

typedef struct {
    float gain;
    float sample_rate;
    uint32_t channels;
} GainState;

static GainState g_state = {1.0f, 48000.0f, 2};

uint32_t fun_get_abi_version(void) { return FUN_ABI_VERSION; }

FunPluginHandle fun_create(void) { return 1; }

void fun_destroy(FunPluginHandle instance) { (void)instance; }

int32_t fun_prepare(FunPluginHandle instance, float sample_rate, uint32_t max_frames, uint32_t channels) {
    (void)instance; (void)max_frames;
    g_state.sample_rate = sample_rate;
    g_state.channels = channels;
    return FUN_OK;
}

int32_t fun_set_parameter(FunPluginHandle instance, uint32_t parameter_id, float value) {
    (void)instance;
    if (parameter_id == 0) { g_state.gain = value; return FUN_OK; }
    return FUN_INVALID_PARAMETER;
}

int32_t fun_process(FunPluginHandle instance, uint32_t input_ptr, uint32_t output_ptr, uint32_t frames) {
    (void)instance;
    float* in = (float*)(uintptr_t)input_ptr;
    float* out = (float*)(uintptr_t)output_ptr;
    uint32_t total = frames * g_state.channels;
    for (uint32_t i = 0; i < total; i++) {
        float x = in[i] * g_state.gain;
        if (x > 1.0f) x = 1.0f;
        if (x < -1.0f) x = -1.0f;
        out[i] = x;
    }
    return FUN_OK;
}

void fun_reset(FunPluginHandle instance) { (void)instance; }

/* Minimal bump allocator for wasm32 freestanding builds (example only). */
extern unsigned char __heap_base;
static uint32_t heap = 0;
uint32_t fun_alloc(uint32_t bytes) {
    if (heap == 0) heap = (uint32_t)(uintptr_t)&__heap_base;
    uint32_t p = heap;
    heap += (bytes + 7u) & ~7u;
    return p;
}
void fun_free(uint32_t ptr, uint32_t bytes) { (void)ptr; (void)bytes; }
