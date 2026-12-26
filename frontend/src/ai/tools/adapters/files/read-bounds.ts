export const FILE_RESULT_MAX_BYTES = 50_000;

export interface FileReadResult {
  content: string;
  bytes: number;
  truncated: boolean;
}
export function boundReadResult(content: string, fileBytes: number): FileReadResult {
  const characters = Array.from(content);
  const create = (length: number): FileReadResult => {
    const bounded = characters.slice(0, length).join("");
    const bytes = Buffer.byteLength(bounded, "utf8");
    return { content: bounded, bytes, truncated: bytes < fileBytes };
  };
  let low = 0;
  let high = characters.length;
  let result = create(0);
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = create(middle);
    const encodedBytes = Buffer.byteLength(JSON.stringify(candidate), "utf8");
    if (encodedBytes <= FILE_RESULT_MAX_BYTES) {
      result = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return result;
}
