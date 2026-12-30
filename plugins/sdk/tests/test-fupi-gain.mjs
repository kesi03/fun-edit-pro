import fs from 'node:fs';

async function testWasm(path) {
  const bytes = fs.readFileSync(path);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  const required = ['fun_get_abi_version','fun_create','fun_destroy','fun_prepare','fun_set_parameter','fun_process','fun_reset','fun_alloc','fun_free','memory'];
  for (const name of required) if (!(name in e)) throw new Error(`${path} missing export ${name}`);
  if (e.fun_get_abi_version() !== 1) throw new Error(`${path} bad ABI version`);

  const inst = e.fun_create();
  const channels = 2;
  const frames = 4;
  const bytesBuf = frames * channels * 4;
  const inPtr = e.fun_alloc(bytesBuf);
  const outPtr = e.fun_alloc(bytesBuf);
  const rcPrep = e.fun_prepare(inst, 48000, frames, channels);
  if (rcPrep !== 0) throw new Error(`${path} prepare failed ${rcPrep}`);
  const rcParam = e.fun_set_parameter(inst, 0, 0.5); // linear gain
  if (rcParam !== 0) throw new Error(`${path} set_parameter failed ${rcParam}`);

  const mem = new Float32Array(e.memory.buffer);
  const input = [1, -1, 0.5, -0.5, 0.25, -0.25, 2, -2];
  mem.set(input, inPtr / 4);
  const rcProc = e.fun_process(inst, inPtr, outPtr, frames);
  if (rcProc !== 0) throw new Error(`${path} process failed ${rcProc}`);
  const out = Array.from(mem.slice(outPtr / 4, outPtr / 4 + input.length));
  const expected = input.map(v => Math.max(-1, Math.min(1, v * 0.5)));
  for (let i = 0; i < expected.length; i++) {
    if (Math.abs(out[i] - expected[i]) > 1e-6) throw new Error(`${path} mismatch at ${i}: got ${out[i]} expected ${expected[i]}`);
  }
  e.fun_destroy(inst);
  e.fun_free(inPtr, bytesBuf);
  e.fun_free(outPtr, bytesBuf);
  console.log('ok', path);
}

await testWasm('plugins/sdk/examples/gain-c/gain.wasm');
await testWasm('plugins/sdk/examples/gain-rust/gain.wasm');
