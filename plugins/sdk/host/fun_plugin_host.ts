// Fun Universal Plugin Interface (FUPI) host skeleton (draft).
// This is a reference loader shape for Fun Edit Pro; not yet wired into the app.

export type FunResult = 0 | -1 | -2 | -3;

export interface FupiExports {
  memory?: WebAssembly.Memory;
  fun_get_abi_version(): number;
  fun_create(): number;
  fun_destroy(instance: number): void;
  fun_prepare(instance: number, sampleRate: number, maxFrames: number, channels: number): number;
  fun_set_parameter(instance: number, parameterId: number, value: number): number;
  fun_process(instance: number, inputPtr: number, outputPtr: number, frames: number): number;
  fun_reset(instance: number): void;
  fun_alloc(bytes: number): number;
  fun_free(ptr: number, bytes: number): void;
}

export class FupiPlugin {
  private exports: FupiExports;
  private instance = 0;
  private channels = 2;
  private maxFrames = 0;
  private inPtr = 0;
  private outPtr = 0;

  constructor(exports: FupiExports) {
    this.exports = exports;
  }

  init(sampleRate: number, maxFrames: number, channels: number): void {
    const abi = this.exports.fun_get_abi_version();
    if (abi !== 1) throw new Error(`Unsupported FUPI ABI version: ${abi}`);
    this.instance = this.exports.fun_create();
    this.channels = channels;
    this.maxFrames = maxFrames;
    const bytes = maxFrames * channels * 4;
    this.inPtr = this.exports.fun_alloc(bytes);
    this.outPtr = this.exports.fun_alloc(bytes);
    const rc = this.exports.fun_prepare(this.instance, sampleRate, maxFrames, channels);
    if (rc !== 0) throw new Error(`fun_prepare failed: ${rc}`);
  }

  setParameter(id: number, value: number): void {
    this.exports.fun_set_parameter(this.instance, id, value);
  }

  processInterleaved(input: Float32Array, frames: number): Float32Array {
    const mem = this.exports.memory;
    if (!mem) throw new Error('FUPI plugin exports no memory');
    if (frames > this.maxFrames) throw new Error('frames > maxFrames');
    const count = frames * this.channels;
    new Float32Array(mem.buffer, this.inPtr, count).set(input.subarray(0, count));
    const rc = this.exports.fun_process(this.instance, this.inPtr, this.outPtr, frames);
    if (rc !== 0) throw new Error(`fun_process failed: ${rc}`);
    return new Float32Array(mem.buffer, this.outPtr, count).slice();
  }

  destroy(): void {
    if (!this.instance) return;
    const bytes = this.maxFrames * this.channels * 4;
    this.exports.fun_destroy(this.instance);
    if (this.inPtr) this.exports.fun_free(this.inPtr, bytes);
    if (this.outPtr) this.exports.fun_free(this.outPtr, bytes);
    this.instance = 0;
  }
}
