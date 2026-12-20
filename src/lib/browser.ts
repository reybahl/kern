/** WebKit's textarea editing API preserves native undo for plain-text controls. */
export function nativeEdit(command: string, value?: string): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- No replacement preserves textarea undo in WKWebView.
  return document.execCommand(command, false, value);
}

/** Safari still requires this fallback for positioning image drops in textareas. */
export function caretRangeAt(x: number, y: number): globalThis.Range | null {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- WKWebView does not support caretPositionFromPoint.
  return document.caretRangeFromPoint(x, y);
}
