export type ZipEntry = { name: string; data: Uint8Array };

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const blob = new Blob([data as BlobPart]);
  const stream = blob.stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export async function unzip(buf: ArrayBuffer): Promise<ZipEntry[]> {
  const b = new Uint8Array(buf);
  const dv = new DataView(buf);
  const out: ZipEntry[] = [];
  let i = 0;
  while (i + 30 <= b.length) {
    const sig = dv.getUint32(i, true);
    if (sig !== 0x04034b50) break; // local file header
    const method = dv.getUint16(i + 8, true);
    const compSize = dv.getUint32(i + 18, true);
    const nameLen = dv.getUint16(i + 26, true);
    const extraLen = dv.getUint16(i + 28, true);
    const nameStart = i + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = new TextDecoder().decode(b.slice(nameStart, nameStart + nameLen));
    const comp = b.slice(dataStart, dataStart + compSize);
    let data: Uint8Array;
    if (method === 0) data = comp;
    else if (method === 8) data = await inflateRaw(comp);
    else throw new Error(`Unsupported zip compression method ${method} for ${name}`);
    if (!name.endsWith('/')) out.push({ name, data });
    i = dataStart + compSize;
  }
  return out;
}
