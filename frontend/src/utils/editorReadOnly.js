/**
 * Whether the source editor refuses typing: a commenter cannot edit, no one can
 * change the source of a read-only file, and phones only show the source.
 */
export function editorIsReadOnly(file, mobile) {
  return file?.role === "COMMENTER" || !!file?.readOnly || !!mobile;
}
