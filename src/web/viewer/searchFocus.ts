export function keepSearchFocus(dialog: HTMLElement, event: KeyboardEvent) {
  if (event.key !== "Tab") return;
  const controls = dialog.querySelectorAll<HTMLElement>("input, button");
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (!first || !last) return;
  const active = dialog.ownerDocument.activeElement;
  if (event.shiftKey ? active === first : active === last) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
export function searchOptionId(index: number) {
  return "viewer-search-option-" + String(index);
}
