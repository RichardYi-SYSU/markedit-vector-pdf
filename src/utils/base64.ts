/* eslint-disable @typescript-eslint/no-explicit-any */
const U8 = Uint8Array as any;

export async function base64ToBytes(b64: string): Promise<Uint8Array> {
  if (typeof U8.fromBase64 === 'function') {
    try {
      return U8.fromBase64(b64);
    } catch {
      // Fall through for non-canonical input (e.g. embedded whitespace).
    }
  }

  const response = await fetch(`data:application/octet-stream;base64,${b64}`);
  return new Uint8Array(await response.arrayBuffer());
}

export async function dataUrlToBytes(url: string): Promise<Uint8Array> {
  const comma = url.indexOf(',');
  if (comma > 0 && /;base64$/i.test(url.slice(0, comma))) {
    return base64ToBytes(url.slice(comma + 1));
  }

  const response = await fetch(url);
  return new Uint8Array(await response.arrayBuffer());
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof (bytes as any).toBase64 === 'function') {
    return (bytes as any).toBase64();
  }

  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk) as unknown as number[]);
  }
  return btoa(binary);
}
