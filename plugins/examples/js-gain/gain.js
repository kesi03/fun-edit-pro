// JS gain plugin example (fun-js-v1)
// export process({ channels, sampleRate, params, context })
export function process({ channels, sampleRate, params }) {
  const db = Number(params?.gainDb ?? 0);
  const g = Math.pow(10, db / 20);
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) ch[i] = Math.max(-1, Math.min(1, ch[i] * g));
  }
}
