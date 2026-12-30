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

#[no_mangle]
pub extern "C" fn process_gain(ptr: *mut f32, len: u32, _sample_rate: u32, _channels: u32, gain_db: f32) {
    unsafe {
        let data = std::slice::from_raw_parts_mut(ptr, len as usize);
        let g = db_to_gain(gain_db);
        for s in data.iter_mut() { *s = (*s * g).clamp(-1.0, 1.0); }
    }
}

// Backward-compatible entrypoint
#[no_mangle]
pub extern "C" fn process(ptr: *mut f32, len: u32, sample_rate: u32, channels: u32) {
    process_gain(ptr, len, sample_rate, channels, -2.0);
}
