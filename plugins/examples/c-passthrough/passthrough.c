// Minimal C passthrough example for fun-dsp-v1
// Build (example): clang --target=wasm32 -O2 -nostdlib -Wl,--no-entry -Wl,--export-all -o passthrough.wasm passthrough.c

__attribute__((export_name("process")))
void process(float* ptr, int len, int sample_rate, int channels) {
    // passthrough: audio in/out buffer is modified in place
    (void)ptr; (void)len; (void)sample_rate; (void)channels;
}

// Proposed v2-style interleaved in/out API
__attribute__((export_name("fun_plugin_api_version")))
int fun_plugin_api_version(void) { return 2; }

__attribute__((export_name("fun_process")))
int fun_process(const float* in_ptr, float* out_ptr, int frames, int channels, float sample_rate) {
    (void)sample_rate;
    int n = frames * channels;
    for (int i = 0; i < n; i++) out_ptr[i] = in_ptr[i];
    return 0;
}
