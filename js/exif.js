// Minimal EXIF reader: DateTimeOriginal from JPEG files
'use strict';
async function readExifDate(file) {
  try {
    if (!/jpe?g$/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) return null;
    const buf = await file.slice(0, 262144).arrayBuffer();
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xFFD8) return null;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off), len = v.getUint16(off + 2);
      if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10);
      if ((marker & 0xFF00) !== 0xFF00) break;
      off += 2 + len;
    }
  } catch (e) { /* ignore */ }
  return null;
}
function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
  const readIfd = (ifd) => {
    const n = u16(ifd), tags = {};
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12, tag = u16(e), cnt = u32(e + 4);
      tags[tag] = { type: u16(e + 2), cnt, valOff: cnt > 4 ? u32(e + 8) : e + 8, val: u32(e + 8) };
    }
    return tags;
  };
  const str = (o, n) => { let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(t + o + i)); return s; };
  const ifd0 = readIfd(u32(4));
  let ds = null;
  if (ifd0[0x8769]) { const ex = readIfd(ifd0[0x8769].val); if (ex[0x9003]) ds = str(ex[0x9003].valOff, ex[0x9003].cnt); }
  if (!ds && ifd0[0x0132]) ds = str(ifd0[0x0132].valOff, ifd0[0x0132].cnt);
  if (!ds) return null;
  const m = ds.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}
window.readExifDate = readExifDate;
