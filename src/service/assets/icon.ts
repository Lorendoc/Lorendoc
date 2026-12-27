export function isIconImage(bytes: Uint8Array): boolean {
  if (bytes.length < 22) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) {
    return false;
  }
  const count = view.getUint16(4, true);
  const directoryEnd = 6 + count * 16;
  if (count === 0 || directoryEnd >= bytes.length) return false;
  for (let entry = 6; entry < directoryEnd; entry += 16) {
    const size = view.getUint32(entry + 8, true);
    const offset = view.getUint32(entry + 12, true);
    if (size === 0 || offset < directoryEnd || offset + size > bytes.length) {
      return false;
    }
  }
  return true;
}
