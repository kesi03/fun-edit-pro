#![no_std]

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! { loop {} }

static mut GAIN: f32 = 1.0;
static mut CHANNELS: u32 = 2;
static mut HEAP: u32 = 0;
extern "C" { static __heap_base: u8; }

#[no_mangle]
pub extern "C" fn fun_get_abi_version() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn fun_create() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn fun_destroy(_instance: u32) {}

#[no_mangle]
pub extern "C" fn fun_prepare(_instance: u32, _sample_rate: f32, _max_frames: u32, channels: u32) -> i32 {
    unsafe { CHANNELS = if channels == 0 { 1 } else { channels }; }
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
        let mut i = 0;
        while i < total {
            let mut x = input[i] * GAIN;
            if x > 1.0 { x = 1.0; }
            if x < -1.0 { x = -1.0; }
            output[i] = x;
            i += 1;
        }
    }
    0
}

#[no_mangle]
pub extern "C" fn fun_reset(_instance: u32) {}

#[no_mangle]
pub extern "C" fn fun_alloc(bytes: u32) -> u32 {
    unsafe {
        if HEAP == 0 { HEAP = (&__heap_base as *const u8 as u32 + 7) & !7; }
        let p = HEAP;
        HEAP += (bytes + 7) & !7;
        p
    }
}

#[no_mangle]
pub extern "C" fn fun_free(_ptr: u32, _bytes: u32) {}
