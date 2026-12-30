// audio-worklet.ts - playback processor (WASM DSP hook point)
class FunPlayerProcessor extends AudioWorkletProcessor {
  private channels: Float32Array[] = []
  private pos = 0
  private playing = false
  private loop = false
  private gain = 1

  constructor() {
    super()
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.type === 'load') {
        this.channels = d.channels.map((c: ArrayBuffer) => new Float32Array(c))
        this.pos = 0
      } else if (d.type === 'play') {
        this.playing = true
        if (typeof d.pos === 'number') this.pos = d.pos | 0
      } else if (d.type === 'pause') {
        this.playing = false
      } else if (d.type === 'stop') {
        this.playing = false
        this.pos = 0
      } else if (d.type === 'loop') {
        this.loop = !!d.value
      } else if (d.type === 'gain') {
        this.gain = Number(d.value) || 0
      }
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const out = outputs[0]
    if (!out || out.length === 0) return true
    const frames = out[0].length
    for (let i = 0; i < frames; i++) {
      let has = false
      if (this.playing && this.channels.length > 0 && this.pos < (this.channels[0]?.length || 0)) {
        has = true
        for (let ch = 0; ch < out.length; ch++) {
          const src = this.channels[ch] || this.channels[0]
          out[ch][i] = (src[this.pos] || 0) * this.gain
        }
        this.pos++
        if (this.pos >= (this.channels[0]?.length || 0)) {
          if (this.loop) this.pos = 0
          else { this.playing = false; this.port.postMessage({ type: 'ended' }) }
        }
      }
      if (!has) {
        for (let ch = 0; ch < out.length; ch++) out[ch][i] = 0
      }
    }
    // report position occasionally
    if ((currentFrame % 2048) < frames) this.port.postMessage({ type: 'pos', pos: this.pos })
    return true
  }
}
registerProcessor('fun-player', FunPlayerProcessor)
export {}
