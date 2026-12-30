// Kotlin/JS example (compile to JS, package as fun-js-v1)
@JsExport
fun process(args: dynamic) {
    val channels = args.channels
    val params = args.params
    val gainDb = (params.gainDb as? Number)?.toDouble() ?: 0.0
    val g = kotlin.math.pow(10.0, gainDb / 20.0)
    val nCh = channels.length as Int
    for (c in 0 until nCh) {
        val ch = channels[c]
        val len = ch.length as Int
        for (i in 0 until len) {
            val x = (ch[i] as Double) * g
            ch[i] = when {
                x > 1.0 -> 1.0
                x < -1.0 -> -1.0
                else -> x
            }
        }
    }
}
