// Frame capture pipeline for the scanner. It turns the current video frame into a JPEG Blob
// that POST /api/cards/identify accepts. The identifier itself is not built yet (501 in v1).

export type CaptureOptions = {
  /** Longest edge in pixels. Keeps uploads small. */
  maxEdge?: number;
  quality?: number;
};

/** Returns the scaled draw size for a source of the given dimensions. */
export function scaledSize(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Captures one frame from a playing video element. */
export function captureFrame(
  video: HTMLVideoElement,
  options: CaptureOptions = {}
): Promise<Blob> {
  const { maxEdge = 1280, quality = 0.9 } = options;
  const sourceWidth = video.videoWidth;
  const sourceHeight = video.videoHeight;
  if (!sourceWidth || !sourceHeight) {
    return Promise.reject(new Error("The camera has not started yet. Try again in a moment."));
  }
  const size = scaledSize(sourceWidth, sourceHeight, maxEdge);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return Promise.reject(new Error("This browser cannot draw camera frames."));
  }
  ctx.drawImage(video, 0, 0, size.width, size.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the captured frame."))),
      "image/jpeg",
      quality
    );
  });
}

/** Whether this browser can open a camera stream at all. */
export function cameraSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}
