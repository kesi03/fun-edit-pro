// TypeScript gain plugin example (compile to JS, then package as fun-js-v1)
export type ProcessArgs = {
  channels: Float32Array[];
  sampleRate: number;
  params: Record<string, number | string | boolean>;
  context?: unknown;
};

export function process({ channels, params }: ProcessArgs): void {
  const db = Number(params?.gainDb ?? 0);
  const g = Math.pow(10, db / 20);
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) ch[i] = Math.max(-1, Math.min(1, ch[i] * g));
  }
}
