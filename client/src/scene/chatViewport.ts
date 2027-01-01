export interface ViewportBounds { left: number; top: number; width: number; height: number }
export interface PanelBounds { left: number; top: number; right: number; bottom: number }

/** Compare natural layout with the visible region, including layout-resizing keyboards. */
export function constrainChatViewport(viewport: ViewportBounds, panel: PanelBounds | null): ViewportBounds | null {
  if (![viewport.left, viewport.top, viewport.width, viewport.height].every(Number.isFinite) ||
      viewport.width <= 0 || viewport.height <= 0 || panel == null) return null;
  const clipped = panel.left < viewport.left || panel.top < viewport.top ||
    panel.right > viewport.left + viewport.width || panel.bottom > viewport.top + viewport.height;
  return clipped ? viewport : null;
}

/** A viewport-event-only layout read; restore attributes before the browser can paint. */
export function naturalChatBounds(panel: HTMLElement): PanelBounds {
  if (!panel.hasAttribute("data-visual-viewport-constrained")) return panel.getBoundingClientRect();
  const style = panel.getAttribute("style");
  const constrained = panel.getAttribute("data-visual-viewport-constrained")!;
  try {
    for (const name of ["top", "left", "right", "bottom", "width", "max-height", "overflow"]) panel.style.removeProperty(name);
    panel.removeAttribute("data-visual-viewport-constrained");
    return panel.getBoundingClientRect();
  } finally {
    if (style == null) panel.removeAttribute("style");
    else panel.setAttribute("style", style);
    panel.setAttribute("data-visual-viewport-constrained", constrained);
  }
}
