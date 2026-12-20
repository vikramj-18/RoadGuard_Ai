/**
 * Safe CSV cell sanitization (neutralizes spreadsheet formula injection)
 * and browser-side video keyframe extraction for Perception Agent analysis.
 */
export function sanitizeCsvCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trimStart();
  if (
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    value.startsWith('\t') ||
    value.startsWith('\r')
  ) {
    return `'${value}`;
  }
  return value;
}

export function sanitizeCsvRows<T extends Record<string, unknown>>(rows: T[]): Array<Record<string, unknown>> {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(row)) {
      out[key] = sanitizeCsvCell(val);
    }
    return out;
  });
}

export function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Extracts a representative keyframe from an uploaded video file using <video> + <canvas>
 * inside the browser and returns a JPEG data URL (max 1280px wide) ready for Perception Agent analysis.
 */
export async function extractVideoKeyframe(file: File): Promise<{ dataUrl: string; width: number; height: number; timestampSec: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    const cleanup = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timed out while decoding video frame in browser. Try a shorter MP4/WebM clip.'));
    }, 10_000);

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Browser could not decode this video format. Try MP4 (H.264) or WebM.'));
    };

    video.onloadedmetadata = () => {
      const targetSec = Number.isFinite(video.duration) && video.duration > 1
        ? Math.min(2, video.duration * 0.25)
        : 0;
      try {
        video.currentTime = targetSec;
      } catch {
        window.clearTimeout(timer);
        cleanup();
        reject(new Error('Failed seeking video frame for extraction.'));
      }
    };

    video.onseeked = () => {
      try {
        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 360;
        const scale = Math.min(1, 1280 / Math.max(vw, 1));
        const cw = Math.max(1, Math.round(vw * scale));
        const ch = Math.max(1, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Could not initialize canvas context.');
        }
        ctx.drawImage(video, 0, 0, cw, ch);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        const ts = Number(video.currentTime.toFixed(2));
        window.clearTimeout(timer);
        cleanup();
        resolve({ dataUrl, width: cw, height: ch, timestampSec: ts });
      } catch (err) {
        window.clearTimeout(timer);
        cleanup();
        reject(err instanceof Error ? err : new Error('Frame extraction failed.'));
      }
    };
  });
}
