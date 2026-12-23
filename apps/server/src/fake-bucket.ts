/** An R2 bucket in memory, for tests. */
export function fakeBucket() {
  const objects = new Map<string, { bytes: Uint8Array; customMetadata?: Record<string, string> }>();
  const bucket = {
    async put(key: string, value: unknown, opts?: { customMetadata?: Record<string, string> }) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) bytes = value;
      else if (typeof value === "string") bytes = new TextEncoder().encode(value);
      else if (value instanceof ReadableStream) bytes = new Uint8Array(await new Response(value).arrayBuffer());
      else bytes = new Uint8Array();
      objects.set(key, { bytes, customMetadata: opts?.customMetadata });
    },
    async head(key: string) {
      const found = objects.get(key);
      if (!found) return null;
      return { size: found.bytes.byteLength, customMetadata: found.customMetadata };
    },
    async get(key: string, opts?: { range?: { offset?: number; length?: number } }) {
      const found = objects.get(key);
      if (!found) return null;
      const offset = opts?.range?.offset ?? 0;
      const slice =
        opts?.range?.length !== undefined
          ? found.bytes.subarray(offset, offset + opts.range.length)
          : found.bytes.subarray(offset);
      return {
        body: new Blob([slice.slice()]).stream(),
        size: found.bytes.byteLength,
        customMetadata: found.customMetadata,
        async text() {
          return new TextDecoder().decode(slice);
        },
        async arrayBuffer() {
          return slice.slice().buffer;
        },
      };
    },
    async delete(keys: string | string[]) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects };
}
