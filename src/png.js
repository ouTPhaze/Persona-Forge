/* Minimal PNG tEXt chunk reader / writer (SillyTavern-style "chara" metadata). */
(function () {
  const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function isPng(u8) { return u8.length > 8 && SIG.every((b, i) => u8[i] === b); }

  function readChunks(u8) {
    if (!isPng(u8)) throw new Error('Not a PNG file');
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const chunks = [];
    let p = 8;
    while (p + 8 <= u8.length) {
      const len = dv.getUint32(p);
      const type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
      const data = u8.subarray(p + 8, p + 8 + len);
      chunks.push({ type, data });
      p += 12 + len;
      if (type === 'IEND') break;
    }
    return chunks;
  }

  function writeChunks(chunks) {
    let total = 8;
    for (const c of chunks) total += 12 + c.data.length;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    out.set(SIG, 0);
    let p = 8;
    for (const c of chunks) {
      dv.setUint32(p, c.data.length);
      const typeBytes = new Uint8Array([...c.type].map(ch => ch.charCodeAt(0)));
      out.set(typeBytes, p + 4);
      out.set(c.data, p + 8);
      const crcIn = new Uint8Array(4 + c.data.length);
      crcIn.set(typeBytes, 0);
      crcIn.set(c.data, 4);
      dv.setUint32(p + 8 + c.data.length, crc32(crcIn));
      p += 12 + c.data.length;
    }
    return out;
  }

  function latin1(str) { const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 0xff; return u; }
  function fromLatin1(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; }

  /** Returns { keyword: text } for all tEXt chunks (iTXt uncompressed too). */
  function readText(u8) {
    const out = {};
    for (const c of readChunks(u8)) {
      if (c.type === 'tEXt') {
        const z = c.data.indexOf(0);
        if (z < 0) continue;
        out[fromLatin1(c.data.subarray(0, z))] = fromLatin1(c.data.subarray(z + 1));
      } else if (c.type === 'iTXt') {
        const z = c.data.indexOf(0);
        if (z < 0 || c.data[z + 1] !== 0) continue; // compressed iTXt not supported
        let q = z + 3;
        q = c.data.indexOf(0, q) + 1; // language tag
        q = c.data.indexOf(0, q) + 1; // translated keyword
        out[fromLatin1(c.data.subarray(0, z))] = new TextDecoder().decode(c.data.subarray(q));
      }
    }
    return out;
  }

  /** Replace / add tEXt chunks. entries: { keyword: asciiText }. Inserted before IEND. */
  function writeText(u8, entries) {
    const keys = new Set(Object.keys(entries).map(k => k.toLowerCase()));
    const chunks = readChunks(u8).filter(c => {
      if (c.type !== 'tEXt' && c.type !== 'iTXt') return true;
      const z = c.data.indexOf(0);
      return !keys.has(fromLatin1(c.data.subarray(0, z)).toLowerCase());
    });
    const iend = chunks.findIndex(c => c.type === 'IEND');
    const add = Object.entries(entries).map(([k, v]) => {
      const kb = latin1(k), vb = latin1(v);
      const d = new Uint8Array(kb.length + 1 + vb.length);
      d.set(kb, 0); d.set(vb, kb.length + 1);
      return { type: 'tEXt', data: d };
    });
    chunks.splice(iend < 0 ? chunks.length : iend, 0, ...add);
    return writeChunks(chunks);
  }

  function b64encodeUtf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decodeUtf8(b64) {
    const bin = atob(b64.trim());
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(u);
  }

  window.PNGMeta = { isPng, readText, writeText, b64encodeUtf8, b64decodeUtf8, crc32 };
})();
