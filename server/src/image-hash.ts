/**
 * 纯代码图片去重：感知哈希（dHash）。
 * 对比像素本身，不调 LLM API，零 AI 成本。
 */
import sharp from 'sharp';

export type ImageHash = string;

/** 两个 hex 哈希的汉明距离 */
export function hamming(a: ImageHash, b: ImageHash): number {
  if (a.length !== b.length) return 999;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    const xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    diff += (xor.toString(2).match(/1/g) || []).length;
  }
  return diff;
}

/** dHash 阈值：汉明距离 ≤ 10 认为同一张 */
export const SIM_THRESHOLD = 10;
export function isSimilar(a: ImageHash, b: ImageHash, maxDist = SIM_THRESHOLD): boolean {
  return hamming(a, b) <= maxDist;
}

/** 从图片 Buffer 算 64bit dHash → 16 位 hex */
export async function dHash(buf: Buffer): Promise<ImageHash | null> {
  try {
    // resize 9×8 + 灰度 → 每行 9 像素共 8 行 = 72 像素
    const data = await sharp(buf)
      .resize(9, 8, { fit: 'fill', kernel: 'nearest' })
      .grayscale()
      .raw()
      .toBuffer();

    // 每行相邻像素 8 次比较 × 8 行 = 64 bit
    let bits = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const left = data[y * 9 + x];
        const right = data[y * 9 + x + 1];
        bits += right > left ? '1' : '0';
      }
    }
    let hex = '';
    for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    return hex;
  } catch {
    return null;
  }
}

/** 下载图片 URL 并算 dHash。超时 10s。可接受本地文件 Buffer / base64（兜底：URL 过期时从本地备份算） */
export async function dHashUrl(url: string, timeoutMs = 10_000): Promise<{ hash: ImageHash | null; ok: boolean }> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (!resp.ok) return { hash: null, ok: false };
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length === 0 || buf.length > 8 * 1024 * 1024) return { hash: null, ok: false };
    const hash = await dHash(buf);
    return { hash, ok: hash !== null };
  } catch {
    return { hash: null, ok: false };
  }
}

/** 从本地 Buffer 算 hash（URL 过期时的兜底） */
export async function dHashBuffer(buf: Buffer): Promise<{ hash: ImageHash | null; ok: boolean }> {
  if (buf.length === 0 || buf.length > 8 * 1024 * 1024) return { hash: null, ok: false };
  const hash = await dHash(buf);
  return { hash, ok: hash !== null };
}
