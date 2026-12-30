// Java example (DSP logic). For Fun Edit Pro today, compile/bridge to JS (fun-js-v1)
// or use a Java->WASM toolchain when available.
public class GainPlugin {
    public static void process(float[][] channels, float sampleRate, double gainDb) {
        double g = Math.pow(10.0, gainDb / 20.0);
        for (int c = 0; c < channels.length; c++) {
            float[] ch = channels[c];
            for (int i = 0; i < ch.length; i++) {
                double x = ch[i] * g;
                if (x > 1.0) x = 1.0;
                if (x < -1.0) x = -1.0;
                ch[i] = (float) x;
            }
        }
    }
}
