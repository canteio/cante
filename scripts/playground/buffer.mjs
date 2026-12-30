// core uses Buffer twice: to measure the secret and to join a request body.
const enc = new TextEncoder();
const dec = new TextDecoder();
export const Buffer = {
  byteLength: (value) => enc.encode(value).length,
  concat(chunks) {
    const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    return { toString: () => dec.decode(all) };
  },
};
