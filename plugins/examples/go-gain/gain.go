package main

//export alloc
func alloc(n uint32) *float32 {
	buf := make([]float32, n)
	return &buf[0]
}

//export process_gain
func process_gain(ptr *float32, length uint32, sampleRate uint32, channels uint32, gainDb float32) {
	// TinyGo/wasm example stub: real implementation needs memory access helpers.
	_ = ptr; _ = length; _ = sampleRate; _ = channels; _ = gainDb
}

func main() {}
