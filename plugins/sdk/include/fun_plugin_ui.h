#ifndef FUN_PLUGIN_UI_H
#define FUN_PLUGIN_UI_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Optional UI ABI draft for FUPI plugins.
 * This is for WASM-drawn/custom plugin editors. Auto-UI from params does not need it.
 */

typedef enum {
    FUN_UI_EVENT_NONE = 0,
    FUN_UI_EVENT_MOUSE_DOWN = 1,
    FUN_UI_EVENT_MOUSE_UP = 2,
    FUN_UI_EVENT_MOUSE_MOVE = 3,
    FUN_UI_EVENT_WHEEL = 4,
    FUN_UI_EVENT_KEY_DOWN = 5,
    FUN_UI_EVENT_KEY_UP = 6
} FunUiEventType;

typedef struct {
    uint32_t type;      /* FunUiEventType */
    float x;
    float y;
    float dx;
    float dy;
    uint32_t button;
    uint32_t key;
    uint32_t modifiers;
} FunUiEvent;

typedef struct {
    uint32_t width;
    uint32_t height;
    uint32_t pixel_ptr; /* RGBA8888 buffer in linear memory */
    uint32_t pixel_bytes;
} FunUiFrame;

/* Host queries UI capabilities/size */
int32_t fun_ui_get_size(uint32_t instance, uint32_t* width, uint32_t* height);

/* Host creates/destroys UI state (separate from audio instance if desired) */
uint32_t fun_ui_create(uint32_t plugin_instance);
void fun_ui_destroy(uint32_t ui_instance);

/* Host sends input events */
int32_t fun_ui_event(uint32_t ui_instance, const FunUiEvent* event);

/* Plugin renders into frame buffer; host displays it (canvas/WebGL). */
int32_t fun_ui_render(uint32_t ui_instance, FunUiFrame* frame);

/* Optional: plugin notifies host param changed; host can poll */
int32_t fun_ui_get_changed_param(uint32_t ui_instance, uint32_t* parameter_id, float* value);

#ifdef __cplusplus
}
#endif

#endif /* FUN_PLUGIN_UI_H */
