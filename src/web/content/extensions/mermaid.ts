import DOMPurify from "dompurify";

export const diagramLimits = {
  bytes: 16384,
  lines: 200,
  lineLength: 512,
  edges: 100,
  tokens: 1200,
  svgLength: 1000000,
  elements: 5000,
  timeout: 5000,
};

export function checkDiagram(source: string) {
  const limits = diagramLimits;
  const lines = source.split(/\r\n?|\n/u);
  if (
    new TextEncoder().encode(source).length > limits.bytes ||
    lines.length > limits.lines ||
    lines.some((line) => line.length > limits.lineLength) ||
    (source.match(/--|==|-\.-|->|~~|&/gu)?.length ?? 0) > limits.edges ||
    (source.match(/[\p{L}\p{N}_]+|[^\s]/gu)?.length ?? 0) > limits.tokens
  )
    throw Error("Diagram exceeds the size or complexity limit.");
  if (
    /^\s*---|%%\s*\{|<\/?[a-z!]|@\s*\{|(?:https?|javascript|data|file|vbscript)\s*:|\/\/|(?:^|[\s;])(?:click|call|href|link|links|callback|style|classDef|linkStyle|cssClass|image)\b|url\s*\(|@import|\\|#(?:x[\da-f]+|\d+);/imu.test(
      source,
    )
  )
    throw Error(
      "Diagram configuration, HTML, external resources and actions are disabled.",
    );
}

export function cleanSvg(raw: string) {
  if (
    raw.length > diagramLimits.svgLength ||
    /<!DOCTYPE|<\?xml|<foreignObject|<script|<image\b|<a\b|\son[a-z]+\s*=|@import|url\s*\((?!#[\w.-]+\))/iu.test(
      raw,
    )
  )
    throw Error("Unsupported diagram output.");
  const clean = DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true },
    FORBID_TAGS: [
      "a",
      "foreignObject",
      "image",
      "use",
      "animate",
      "animateMotion",
      "animateTransform",
      "set",
      "script",
    ],
    FORBID_ATTR: ["href", "xlink:href", "src", "xml:base"],
    ALLOW_DATA_ATTR: false,
  });
  const doc = new DOMParser().parseFromString(clean, "image/svg+xml");
  const svg = doc.documentElement;
  if (
    svg.localName !== "svg" ||
    svg.namespaceURI !== "http://www.w3.org/2000/svg" ||
    !svg.hasAttribute("viewBox") ||
    doc.querySelectorAll("*").length > diagramLimits.elements
  )
    throw Error("Invalid or oversized diagram output.");
  return clean;
}

// The opaque-origin frame receives only source text and a theme via postMessage.
// No authored text is interpolated into its HTML or executed as script.
let bundle: string | undefined;
export function setDiagramBundle(url: string) {
  bundle = new URL(url, document.baseURI).href;
}

export function renderDiagram(
  source: string,
  dark: boolean,
  signal: AbortSignal,
) {
  checkDiagram(source);
  if (!bundle) throw Error("Mermaid is unavailable.");
  const script = document.createElement("script");
  script.src = bundle;
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  script.setAttribute("nonce", nonce);
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.className = "ld-diagram-frame";
  const limits = diagramLimits;
  frame.srcdoc =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'nonce-" +
    nonce +
    "'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
    script.outerHTML +
    '<body><script nonce="' +
    nonce +
    '">' +
    'addEventListener("message",async({source,data})=>{if(source!==parent)return;try{' +
    'mermaid.initialize({startOnLoad:false,securityLevel:"strict",htmlLabels:false,flowchart:{htmlLabels:false},suppressErrorRendering:true,theme:data.dark?"dark":"default",maxTextSize:data.bytes,maxEdges:data.edges});' +
    'const {svg}=await mermaid.render("ldDiagram",data.text);parent.postMessage({svg},"*");' +
    '}catch{parent.postMessage({error:true},"*");}},{once:true});</script>';
  return new Promise<string>((resolve, reject) => {
    const start = performance.now();
    const timeout = window.setTimeout(expire, limits.timeout);
    function finish() {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", cancel);
      frame.remove();
    }
    function expire() {
      finish();
      reject(Error("Diagram rendering timed out."));
    }
    function cancel() {
      finish();
      reject(Error("Rendering cancelled."));
    }
    function receive(event: MessageEvent<unknown>) {
      if (!frame.contentWindow || event.source !== frame.contentWindow) return;
      if (performance.now() - start > limits.timeout) {
        expire();
        return;
      }
      finish();
      const result = event.data;
      if (
        !result ||
        typeof result !== "object" ||
        !("svg" in result) ||
        typeof result.svg !== "string"
      ) {
        reject(
          Error("Cannot render Mermaid. Check the syntax or the local bundle."),
        );
        return;
      }
      try {
        resolve(cleanSvg(result.svg));
      } catch (error) {
        reject(
          error instanceof Error ? error : Error("Invalid diagram output."),
        );
      }
    }
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener("abort", cancel);
    window.addEventListener("message", receive);
    frame.onload = () => {
      frame.contentWindow?.postMessage(
        { text: source, dark, bytes: limits.bytes, edges: limits.edges },
        "*",
      );
    };
    document.body.append(frame);
  });
}
