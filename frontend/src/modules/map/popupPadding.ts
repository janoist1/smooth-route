const margin = 16

type Overlays = {
  nav?: DOMRectReadOnly
  planner?: DOMRectReadOnly
  zoom?: DOMRectReadOnly
}

export function getPopupPadding(
  map: DOMRectReadOnly,
  popupWidth: number,
  { nav, planner, zoom }: Overlays,
): { topLeft: [number, number]; bottomRight: [number, number] } {
  const overlapsMap = (panel?: DOMRectReadOnly): panel is DOMRectReadOnly =>
    !!panel && Math.min(panel.right, map.right) > Math.max(panel.left, map.left)
      && Math.min(panel.bottom, map.bottom) > Math.max(panel.top, map.top)

  const bottomPadding = (panel: DOMRectReadOnly) => Math.ceil(panel.bottom - map.top) + margin
  let x = margin
  let y = overlapsMap(nav) ? bottomPadding(nav) : margin

  if (overlapsMap(planner)) {
    const rightOfPlanner = Math.ceil(planner.right - map.left) + margin
    if (rightOfPlanner + popupWidth + margin <= map.width) {
      x = rightOfPlanner
    } else {
      y = Math.max(y, bottomPadding(planner))
    }
  }

  if (overlapsMap(zoom) && x < zoom.right - map.left + margin) {
    y = Math.max(y, bottomPadding(zoom))
  }

  return { topLeft: [x, y], bottomRight: [margin, margin] }
}
