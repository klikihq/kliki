/**
 * `canvas.toBlob` waits until the browser has a quiet moment between two frames. A tab that isn't
 * being drawn has none, so work with pictures could take many seconds there. This doesn't wait.
 */
export function fileOfCanvas(canvas: HTMLCanvasElement, type: string, quality?: number): Blob {
  const [head, data] = canvas.toDataURL(type, quality).split(',');
  // What a browser answers when the picture is too large for it.
  if (!data) throw new Error('no picture');
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: head!.slice(5, head!.indexOf(';')) });
}
