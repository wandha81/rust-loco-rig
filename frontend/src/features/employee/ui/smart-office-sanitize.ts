import type { SmartDisplayContent } from "@/features/employee";
import { isSafeSmartDisplayUrl } from "@/features/employee/domain/workstation-preferences";
import { renderMermaidSvg } from "@/features/visual-guide/ui/mermaid-client";

/**
 * Passive-HTML sanitization for smart-office display content: tag and
 * attribute allowlists, CSS scrubbing, and the restricted document.
 * Extracted verbatim from SmartVirtualOfficeScene (slice 4af).
 */
export const HTML_DISPLAY_TAGS = new Set([
  "main", "section", "article", "header", "footer", "nav", "aside", "div", "span", "p",
  "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "dl", "dt", "dd",
  "table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "th", "td",
  "strong", "b", "em", "i", "u", "s", "small", "sub", "sup", "mark", "del", "ins", "a", "address", "data", "meter", "progress", "button", "input", "select", "option", "textarea",
  "code", "pre", "blockquote", "q", "abbr", "time", "figure", "figcaption", "details", "summary",
  "br", "hr", "wbr", "img", "picture", "svg", "g", "path", "rect", "circle", "ellipse", "line",
  "polyline", "polygon", "text", "tspan", "defs", "lineargradient", "radialgradient", "stop", "clippath", "mask", "title", "desc", "style",
]);
export const HTML_DROP_CONTENT_TAGS = new Set(["script", "iframe", "object", "embed", "form", "link", "meta", "base", "video", "audio", "source", "track", "template", "noscript"]);
export const HTML_VOID_TAGS = new Set(["br", "hr", "wbr", "img", "col", "input"]);
export const HTML_SAFE_ATTRIBUTES = new Set([
  "class", "id", "title", "alt", "width", "height", "colspan", "rowspan", "scope", "role", "dir", "lang", "type", "value", "placeholder", "checked", "selected", "min", "max", "step", "multiple", "readonly",
  "aria-label", "aria-hidden", "viewbox", "preserveaspectratio", "xmlns", "d", "fill", "fill-rule", "stroke", "stroke-width",
  "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "fill-opacity", "stop-color", "stop-opacity", "opacity",
  "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "x2", "y1", "y2", "points", "transform", "gradientunits", "gradienttransform",
  "offset", "font-family", "font-size", "text-anchor", "dominant-baseline", "vector-effect",
]);
export const SVG_ATTRIBUTE_CASE: Record<string, string> = { viewbox: "viewBox", preserveaspectratio: "preserveAspectRatio", gradientunits: "gradientUnits", gradienttransform: "gradientTransform" };
export const SVG_PAINT_ATTRIBUTES = new Set(["fill", "stroke", "stop-color"]);
export const SAFE_SVG_PAINT = /^(?:none|currentcolor|#[0-9a-f]{3,8}|[a-z]{1,20}|rgba?\([0-9\s.,%]+\)|url\(#[a-z_][\w:.-]*\))$/i;

export function escapeHtmlText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function sanitizeCssText(value: string): string {
  return value
    .replace(/@import\b[^;]*(?:;|$)/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/(?:behavior|-moz-binding)\s*:[^;}]+;?/gi, "");
}

export function escapeHtmlAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("\"", "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function sanitizeHtmlFragment(markup: string): string {
  const parsed = new DOMParser().parseFromString(markup, "text/html");
  const serialize = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtmlText(node.textContent ?? "");
    if (!(node instanceof Element)) return "";
    const tag = node.tagName.toLowerCase();
    if (HTML_DROP_CONTENT_TAGS.has(tag) || !HTML_DISPLAY_TAGS.has(tag)) return "";
    if (tag === "style") {
      const css = sanitizeCssText(node.textContent ?? "").replace(/<\/style/gi, "<\\/style");
      return `<style>${css}</style>`;
    }
    const attributes: string[] = [];
    for (const attribute of Array.from(node.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value;
      const outputName = SVG_ATTRIBUTE_CASE[name] ?? name;
      if (tag === "a" && name === "href" && /^#[A-Za-z_][\w:.-]{0,127}$/.test(value)) {
        attributes.push(`href="${escapeHtmlAttribute(value)}"`);
      } else if (SVG_PAINT_ATTRIBUTES.has(name) && SAFE_SVG_PAINT.test(value.trim())) {
        attributes.push(`${outputName}="${escapeHtmlAttribute(value)}"`);
      } else if (HTML_SAFE_ATTRIBUTES.has(name) || name.startsWith("data-")) {
        if (name === "xmlns" && value !== "http://www.w3.org/2000/svg") continue;
        attributes.push(`${outputName}="${escapeHtmlAttribute(value)}"`);
      } else if (name === "style" && !/(?:url\s*\(|@import|expression\s*\(|behavior\s*:|-moz-binding)/i.test(value)) {
        attributes.push(`style="${escapeHtmlAttribute(value)}"`);
      } else if (tag === "img" && name === "src" && /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) {
        attributes.push(`src="${escapeHtmlAttribute(value)}"`);
      }
    }
    if (["button", "input", "select", "option", "textarea"].includes(tag)) attributes.push("disabled=\"\"");
    const outputTag = tag === "lineargradient" ? "linearGradient" : tag === "radialgradient" ? "radialGradient" : tag === "clippath" ? "clipPath" : tag;
    const open = `<${outputTag}${attributes.length ? ` ${attributes.join(" ")}` : ""}>`;
    if (HTML_VOID_TAGS.has(tag)) return open;
    return `${open}${Array.from(node.childNodes, serialize).join("")}</${outputTag}>`;
  };
  const headStyles = Array.from(parsed.head.querySelectorAll("style"), serialize).join("");
  return `${headStyles}${Array.from(parsed.body.childNodes, serialize).join("")}`;
}

export function restrictedDocument(body: string): string {
  const policy = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; media-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#102c29;color:#f0fff8;font:16px system-ui,sans-serif}body>*{box-sizing:border-box}.mermaid-view{width:100%;height:100%;padding:0;display:grid;place-items:center}.mermaid-view svg{display:block;width:100%;height:100%;max-width:100%;max-height:100%}</style></head><body>${body}</body></html>`;
}

let diagramSequence = 0;
export async function setDisplayDocument(frame: HTMLIFrameElement, content: SmartDisplayContent) {
  if (content.kind === "url") {
    if (!isSafeSmartDisplayUrl(content.content)) {
      frame.srcdoc = restrictedDocument("<main style='height:100%;display:grid;place-items:center;padding:1rem;text-align:center;color:#ffc5bf'><p>Only absolute HTTP or HTTPS display URLs are allowed.</p></main>");
      return;
    }
    // Explicit URL mode can run remote page scripts, but stays in a unique opaque origin
    // without same-origin access, forms, popups, downloads, or top-level navigation.
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = content.content;
    return;
  }
  frame.setAttribute("sandbox", "");
  if (content.kind === "html") {
    frame.removeAttribute("src");
    frame.srcdoc = restrictedDocument(sanitizeHtmlFragment(content.content));
    return;
  }
  try {
    const renderedSvg = await renderMermaidSvg(`smart-room-diagram-${++diagramSequence}`, content.content, "workspace-dark");
    const svgDocument = new DOMParser().parseFromString(renderedSvg, "image/svg+xml");
    const svg = svgDocument.documentElement;
    if (svg.localName.toLowerCase() !== "svg" || svgDocument.querySelector("parsererror")) throw new Error("Mermaid returned invalid SVG");
    const viewBox = svg.getAttribute("viewBox");
    if (!viewBox) {
      const width = Number.parseFloat(svg.getAttribute("width") ?? "");
      const height = Number.parseFloat(svg.getAttribute("height") ?? "");
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error("Mermaid SVG has no viewBox");
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    }
    svg.removeAttribute("style");
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const fittedSvg = new XMLSerializer().serializeToString(svg);
    frame.srcdoc = restrictedDocument(`<main class="mermaid-view">${fittedSvg}</main>`);
  } catch {
    frame.srcdoc = restrictedDocument("<main style='height:100%;display:grid;place-items:center;padding:1rem;text-align:center;color:#ffc5bf'><p>Diagram syntax could not be rendered. Edit the Mermaid source and try again.</p></main>");
  }
}
