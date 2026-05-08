let readOnly = false;

/**
 * Updates the process-local UiPath review read-only flag.
 */
export function setUiPathReadOnly(nextReadOnly: boolean): void {
  readOnly = nextReadOnly;
}

/**
 * Returns true when the current UiPath action task is read-only.
 */
export function isUiPathReadOnly(): boolean {
  return readOnly;
}
