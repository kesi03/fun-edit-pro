/**
 * Java bridge example: JS wrapper for fun-js-v1 host.
 * In practice, replace the body with compiled/transpiled Java output.
 */
export function process({ channels, params }) {
  const gainDb = Number(params?.gainDb ?? 0);
  const g = Math.pow(10, gainDb / 20);
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i] * g;
      ch[i] = Math.max(-1, Math.min(1, x));
    }
  }
}
