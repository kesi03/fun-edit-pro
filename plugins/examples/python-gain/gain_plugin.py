# Python example plugin (prototype bridge / Pyodide-style)
# fun-js-v1 equivalent shape when bridged to JS host.

def process(channels, sample_rate, params, context=None):
    """Simple gain plugin.
    channels: list of Float32Array-like buffers
    params: dict
    """
    gain_db = float(params.get("gainDb", 0.0))
    g = 10 ** (gain_db / 20.0)
    for ch in channels:
        for i in range(len(ch)):
            x = ch[i] * g
            ch[i] = 1.0 if x > 1.0 else (-1.0 if x < -1.0 else x)
