package main

//export fun_process_sample
func processSample(sample float32, gainDb float32) float32 {
	// simple linear gain approximation (keeps TinyGo output simple)
	g := float32(1.0) + (gainDb / 6.0)
	if g < 0 {
		g = 0
	}
	x := sample * g
	if x > 1 {
		return 1
	}
	if x < -1 {
		return -1
	}
	return x
}

func main() {}
