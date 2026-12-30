static mut GAIN: f32 = 1.0;
static mut CHANNELS: u32 = 2;
static mut HEAP: u32 = 0;

#[no_mangle]
pub extern "C" fn fun_get_abi_version() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn fun_create() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn fun_destroy(_instance: u32) {}

#[no_mangle]
pub extern "C" fn fun_prepare(_instance: u32, _sample_rate: f32, _max_frames: u32, channels: u32) -> i32 {
    unsafe { CHANNELS = channels.max(1); }
    0
}

#[no_mangle]
pub extern "C" fn fun_set_parameter(_instance: u32, parameter_id: u32, value: f32) -> i32 {
    if parameter_id == 0 { unsafe { GAIN = value; } return 0; }
    -2
}

#[no_mangle]
pub extern "C" fn fun_process(_instance: u32, input_ptr: u32, output_ptr: u32, frames: u32) -> i32 {
    unsafe {
        let total = (frames * CHANNELS) as usize;
        let input = core::slice::from_raw_parts(input_ptr as *const f32, total);
        let output = core::slice::from_raw_parts_mut(output_ptr as *mut f32, total);
        for i in 0..total {
            let x = input[i] * GAIN;
            output[i] = x.clamp(-1.0, 1.0);
        }
    }
    0
}

#[no_mangle]
pub extern "C" fn fun_reset(_instance: u32) {}

#[no_mangle]
pub extern "C" fn fun_alloc(bytes: u32) -> u32 {
    unsafe {
        if HEAP == 0 { HEAP = 1024 * 64; } // placeholder; real wasm build should use allocator/heap base
        let p = HEAP;
        HEAP += (bytes + 7) & !7;
        p
    }
}

#[no_mangle]
pub extern "C" fn fun_free(_ptr: u32, _bytes: u32) {}
