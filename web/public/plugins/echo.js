export function process({ channels, sampleRate, params, state }) {
  const delayMs = Number(params.delayMs ?? 350);
  const feedback = Math.max(0, Math.min(0.95, Number(params.feedback ?? 0.35)));
  const mix = Math.max(0, Math.min(1, Number(params.mix ?? 0.35)));
  const delaySamples = Math.max(1, Math.floor(sampleRate * delayMs / 1000));
  if (!state.buffers || state.buffers.length !== channels.length || state.buffers[0].length !== delaySamples) {
    state.buffers = channels.map(() => new Float32Array(delaySamples));
    state.pos = channels.map(() => 0);
  }
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    const buf = state.buffers[c];
    let pos = state.pos[c] | 0;
    for (let i = 0; i < ch.length; i++) {
      const delayed = buf[pos] || 0;
      const inp = ch[i] || 0;
      buf[pos] = inp + delayed * feedback;
      ch[i] = inp * (1 - mix) + delayed * mix;
      pos++; if (pos >= buf.length) pos = 0;
    }
    state.pos[c] = pos;
  }
}
