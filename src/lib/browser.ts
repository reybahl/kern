/** WebKit's textarea editing API preserves native undo for plain-text controls. */
export function nativeEdit(command: string, value?: string): boolean {
  // oxlint-disable-next-line typescript/no-deprecated -- No replacement preserves textarea undo in WKWebView.
  return document.execCommand(command, false, value);
}

/** Safari still requires this fallback for positioning image drops in textareas. */
export function caretRangeAt(x: number, y: number): globalThis.Range | null {
  // oxlint-disable-next-line typescript/no-deprecated -- WKWebView does not support caretPositionFromPoint.
  return document.caretRangeFromPoint(x, y);
}
