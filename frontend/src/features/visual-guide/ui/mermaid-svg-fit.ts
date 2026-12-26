/**
 * SVG fitting helpers for rendered Mermaid charts: viewport fitting,
 * bounding-box union, and in-place element sizing. Extracted verbatim
 * (slice 4au).
 */
/**
 * Makes a rendered Mermaid SVG fit its viewport without clipping.
 *
 * Mermaid sizes flowcharts with fixed intrinsic dimensions and a tight viewBox, so long labels
 * can sit on the right or bottom edge and an inline `max-width` can keep the SVG wider than its
 * container. Setting `width`/`height` to 100% with `preserveAspectRatio="xMidYMid meet"` shows
 * the whole diagram, and a small viewBox padding leaves room for text that reaches the edge.
 */
export function fitMermaidSvg(svg: string): string {
  if (typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") return svg;
  try {
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = document.documentElement;
    if (!root || root.nodeName.toLowerCase() !== "svg") return svg;

    const box = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
    if (box.length === 4 && box.every((value) => Number.isFinite(value)) && box[2] > 0 && box[3] > 0) {
      const padX = Math.max(24, box[2] * 0.06);
      const padY = Math.max(24, box[3] * 0.06);
      root.setAttribute("viewBox", `${box[0] - padX} ${box[1] - padY} ${box[2] + padX * 2} ${box[3] + padY * 2}`);
    }
    root.setAttribute("width", "100%");
    root.setAttribute("height", "100%");
    root.setAttribute("preserveAspectRatio", "xMidYMid meet");
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.maxWidth = "100%";
    root.style.maxHeight = "100%";
    return new XMLSerializer().serializeToString(root);
  } catch {
    return svg;
  }
}

export interface SvgBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function unionBox(left: SvgBox | null, right: SvgBox | null): SvgBox | null {
  if (!left) return right;
  if (!right) return left;
  const x = Math.min(left.x, right.x);
  const y = Math.min(left.y, right.y);
  return {
    x,
    y,
    width: Math.max(left.x + left.width, right.x + right.width) - x,
    height: Math.max(left.y + left.height, right.y + right.height) - y,
  };
}

/**
 * Refines the viewBox once the SVG is in the document.
 *
 * Mermaid's computed viewBox can end a few pixels before the actual painted text (right and
 * bottom are the common casualties). `getBBox()` reports what is really drawn, so the union
 * of the existing viewBox and the measured content, plus generous equal padding, always
 * contains the whole diagram and keeps it centred.
 */
export function fitRenderedSvgElement(svg: SVGSVGElement): void {
  let measured: SvgBox | null = null;
  try {
    const bbox = svg.getBBox();
    if (Number.isFinite(bbox.width) && Number.isFinite(bbox.height) && bbox.width > 0 && bbox.height > 0) {
      measured = { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height };
    }
  } catch {
    measured = null;
  }

  // Root getBBox is reliable in Chromium but not everywhere. Direct child groups carry their
  // own transforms, so map each group's bbox through its screen matrix into root user units
  // and union the result. This catches labels that sit outside Mermaid's declared bounds.
  const rootInverse = svg.getScreenCTM()?.inverse() ?? null;
  if (rootInverse) {
    for (const child of Array.from(svg.children)) {
      if (child.tagName.toLowerCase() !== "g") continue;
      if (child.closest("defs, marker, clipPath, mask, pattern, symbol")) continue;
      try {
        const bbox = (child as SVGGraphicsElement).getBBox();
        if (!(bbox.width > 0 && bbox.height > 0)) continue;
        const elementMatrix = (child as SVGGraphicsElement).getScreenCTM();
        if (!elementMatrix) {
          measured = unionBox(measured, { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height });
          continue;
        }
        const matrix = rootInverse.multiply(elementMatrix);
        const corners = [
          new DOMPoint(bbox.x, bbox.y),
          new DOMPoint(bbox.x + bbox.width, bbox.y),
          new DOMPoint(bbox.x, bbox.y + bbox.height),
          new DOMPoint(bbox.x + bbox.width, bbox.y + bbox.height),
        ].map((point) => point.matrixTransform(matrix));
        const xs = corners.map((point) => point.x);
        const ys = corners.map((point) => point.y);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        measured = unionBox(measured, {
          x,
          y,
          width: Math.max(...xs) - x,
          height: Math.max(...ys) - y,
        });
      } catch {
        // A group that cannot be measured leaves the root measurement in place.
      }
    }
  }

  let declared: SvgBox | null = null;
  const viewBox = svg.viewBox.baseVal;
  if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
    declared = { x: viewBox.x, y: viewBox.y, width: viewBox.width, height: viewBox.height };
  }

  const content = unionBox(declared, measured);
  if (!content || content.width <= 0 || content.height <= 0) return;

  const pad = Math.max(32, Math.max(content.width, content.height) * 0.08);
  svg.setAttribute(
    "viewBox",
    `${content.x - pad} ${content.y - pad} ${content.width + pad * 2} ${content.height + pad * 2}`,
  );
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.maxWidth = "100%";
  svg.style.maxHeight = "100%";
}
