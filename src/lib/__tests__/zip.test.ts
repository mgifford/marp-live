import { describe, expect, it } from 'vitest';
import { crc32, createStoredZip } from '../zip';

function readZip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('No EOCD');
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const out: Record<string, string> = {};
  for (let n = 0; n < count; n += 1) {
    expect(view.getUint32(pos, true)).toBe(0x02014b50);
    const flags = view.getUint16(pos + 8, true);
    expect(flags & 0x0800).toBe(0x0800);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const loopOffset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.slice(pos + 46, pos + 46 + nameLength));
    const localNameLength = view.getUint16(loopOffset + 26, true);
    const localExtraLength = view.getUint16(loopOffset + 28, true);
    const dataStart = loopOffset + 30 + localNameLength + localExtraLength;
    out[name] = new TextDecoder().decode(bytes.slice(dataStart, dataStart + size));
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

describe('deterministic stored ZIP writer', () => {
  it('matches the standard CRC32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('writes sorted UTF-8 entries with stored data, fixed timestamps and deterministic bytes', () => {
    const entries = [
      { path: 'z.txt', bytes: new TextEncoder().encode('last') },
      { path: 'é.md', bytes: new TextEncoder().encode('unicode') },
      { path: 'a.txt', bytes: new TextEncoder().encode('first') },
    ];
    const zip = createStoredZip(entries);
    expect(Array.from(zip.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const extracted = readZip(zip);
    expect(Object.keys(extracted)).toEqual(['a.txt', 'z.txt', 'é.md']);
    expect(extracted['é.md']).toBe('unicode');
    expect(createStoredZip(entries)).toEqual(zip);
    expect(createStoredZip([...entries].reverse())).toEqual(zip);
    expect(new DataView(zip.buffer, zip.byteOffset).getUint16(12, true)).toBe(0x0021);
    expect(new DataView(zip.buffer, zip.byteOffset).getUint16(8, true)).toBe(0);
  });
});
