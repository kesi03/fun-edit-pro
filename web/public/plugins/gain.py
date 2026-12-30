# Fun Edit Pro Python plugin (fun-py-v1)
# process(channels, sample_rate, params, state) mutates channels in place.

import math

def process(channels, sample_rate, params, state):
    gain_db = float(params.get('gainDb', 0.0))
    g = 10 ** (gain_db / 20.0)
    for ch in channels:
        for i in range(len(ch)):
            x = ch[i] * g
            if x > 1.0: x = 1.0
            if x < -1.0: x = -1.0
            ch[i] = x
