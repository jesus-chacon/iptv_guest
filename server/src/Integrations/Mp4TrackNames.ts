import { open } from "node:fs/promises";

const MAX_MOVIE_METADATA_BYTES = 8 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 48;

type RangeReader = (position: number, length: number) => Promise<Buffer>;

const boxHeader = (buffer: Buffer, offset: number, available: number) => {
  if (buffer.length - offset < 8) return;

  const length = buffer.readUInt32BE(offset);
  const headerSize = length === 1 ? 16 : 8;

  if (buffer.length - offset < headerSize) return;

  const size = length === 1 ? Number(buffer.readBigUInt64BE(offset + 8)) : length || available;

  if (!Number.isSafeInteger(size) || size < headerSize || size > available) return;

  return { type: buffer.toString("latin1", offset + 4, offset + 8), headerSize, size };
};

function* boxes(buffer: Buffer) {
  let offset = 0;

  while (offset < buffer.length) {
    const box = boxHeader(buffer, offset, buffer.length - offset);

    if (!box) return;

    yield { type: box.type, data: buffer.subarray(offset + box.headerSize, offset + box.size) };
    offset += box.size;
  }
}

const trackNames = (movie: Buffer) => {
  const names = new Map<number, string>();

  for (const { type, data } of boxes(movie)) {
    if (type !== "trak") continue;

    let id: number | undefined;
    let name: string | undefined;

    for (const child of boxes(data)) {
      if (child.type === "tkhd") {
        const offset = child.data[0] === 1 ? 20 : 12;

        if (child.data.length >= offset + 4) id = child.data.readUInt32BE(offset);
      }
      if (child.type === "udta") {
        for (const tag of boxes(child.data)) {
          if (tag.type === "name" && tag.data.length <= 4096) {
            name = tag.data.toString("utf8").replace(/\0+$/, "").trim();
          }
        }
      }
    }

    if (id && name) names.set(id, name);
  }

  return names;
};

export const readMp4TrackNames = async (size: number, read: RangeReader, signal: AbortSignal) => {
  let offset = 0;

  for (let count = 0; count < MAX_TOP_LEVEL_BOXES && offset + 8 <= size; count++) {
    signal.throwIfAborted();
    const header = await read(offset, Math.min(16, size - offset));
    const box = boxHeader(header, 0, size - offset);

    if (!box) break;
    if (box.type === "moov") {
      const length = box.size - box.headerSize;

      if (length > 0 && length <= MAX_MOVIE_METADATA_BYTES) {
        const metadata = await read(offset + box.headerSize, length);

        if (metadata.length === length) return trackNames(metadata);
      }

      break;
    }

    offset += box.size;
  }

  return new Map<number, string>();
};

export const readFileMp4TrackNames = async (path: string, signal: AbortSignal) => {
  const file = await open(path, "r");

  try {
    const { size } = await file.stat();

    return await readMp4TrackNames(
      size,
      async (position, length) => {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await file.read(buffer, 0, length, position);

        return buffer.subarray(0, bytesRead);
      },
      signal
    );
  } finally {
    await file.close();
  }
};
