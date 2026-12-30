#[no_mangle]
pub extern "C" fn alloc(len: u32) -> *mut f32 {
    let mut v = Vec::<f32>::with_capacity(len as usize);
    let ptr = v.as_mut_ptr();
    std::mem::forget(v);
    ptr
}

#[no_mangle]
pub extern "C" fn free(ptr: *mut f32, len: u32) {
    unsafe { let _ = Vec::from_raw_parts(ptr, len as usize, len as usize); }
}

fn db_to_gain(db: f32) -> f32 { (10.0f32).powf(db / 20.0) }

// v1-style entrypoint (host calls per channel)
#[no_mangle]
pub extern "C" fn process_gain(ptr: *mut f32, len: u32, _sample_rate: u32, _channels: u32, gain_db: f32) {
    unsafe {
        let data = std::slice::from_raw_parts_mut(ptr, len as usize);
        let g = db_to_gain(gain_db);
        for s in data.iter_mut() {
            let x = *s * g;
            // soft clip
            *s = x / (1.0 + x.abs());
        }
    }
}

// Proposed v2-style interleaved in/out process (audio in -> audio out)
#[no_mangle]
pub extern "C" fn fun_plugin_api_version() -> i32 { 2 }

#[no_mangle]
pub extern "C" fn fun_process(in_ptr: *const f32, out_ptr: *mut f32, frames: i32, channels: i32, _sample_rate: f32, gain_db: f32) -> i32 {
    if in_ptr.is_null() || out_ptr.is_null() || frames <= 0 || channels <= 0 { return -1; }
    let n = (frames * channels) as usize;
    let g = db_to_gain(gain_db);
    unsafe {
        let input = std::slice::from_raw_parts(in_ptr, n);
        let output = std::slice::from_raw_parts_mut(out_ptr, n);
        for i in 0..n {
            let x = input[i] * g;
            output[i] = x / (1.0 + x.abs());
        }
    }
    0
}
