import { cloneElement, createContext, Fragment, isValidElement, useContext, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import "@tnp/getgo-logics/styles/question-markdown.css";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { markdownTableBorders, formatMarkdownTables } from "./markdownTableBorders";
import { parseMathText, sizeNestedDelimiters } from "@tnp/getgo-logics/quiz-builder";
import { calculateMathFitScale, normalizeInlineFractionStyle } from "./mathFit";
import { protectMarkdownMath, type ProtectedMarkdownMath } from "./markdownMath";

export type MathTextProps = {
  value: unknown;
  markdown?: boolean;
  nowrap?: boolean;
  autoSize?: boolean;
  spacedLines?: boolean;
  renderAssetImage?: (reference: string, alt: string) => ReactNode;
};

type MathPresentationProps = Pick<MathTextProps, "nowrap" | "autoSize">;

function MarkdownChildren({
  children,
  protectedMath,
  nowrap,
  autoSize,
  spacedLines,
}: { children: ReactNode; protectedMath: ProtectedMarkdownMath; spacedLines?: boolean } & MathPresentationProps) {
  if (typeof children === "string") {
    const markerPattern = /(GETGOMATHPLACEHOLDER\d+TOKEN)/g;
    return <>{children.split(markerPattern).filter(Boolean).map((part, index) => {
      const formula = protectedMath.formulas.get(part);
      const value = formula ? `#math:${JSON.stringify(formula)}#` : part;
      if (formula || !spacedLines || !part.includes("\n"))
        return <MathText autoSize={autoSize} key={index} markdown={false} nowrap={nowrap} value={value} />;
      const lines = part.split("\n");
      return <Fragment key={index}>{lines.map((line, lineIndex) => <Fragment key={lineIndex}>
        {line && <MathText autoSize={autoSize} markdown={false} nowrap={nowrap} value={line} />}
        {lineIndex < lines.length - 1 && <><br /><span aria-hidden="true" className="getgo-line-gap" /></>}
      </Fragment>)}</Fragment>;
    })}</>;
  }
  if (Array.isArray(children)) {
    return <>{children.map((child, index) => {
      const previous = children[index - 1];
      const followsMarkdownBreak = isValidElement(previous) && previous.type === "br";
      const normalizedChild = followsMarkdownBreak && typeof child === "string"
        ? child.replace(/^\r?\n/, "")
        : child;
      return <MarkdownChildren autoSize={autoSize} key={index} nowrap={nowrap} protectedMath={protectedMath} spacedLines={spacedLines}>{normalizedChild}</MarkdownChildren>;
    })}</>;
  }
  if (isValidElement<{ children?: ReactNode }>(children)) {
    // Custom Markdown components process their own children. Wrapping them
    // again (for example a paragraph inside a loose list item) feeds a
    // MarkdownChildren element back into itself indefinitely.
    if (typeof children.type !== "string") return children;
    if (children.type === "code" || children.type === "pre" || children.props.children === undefined) return children;
    return cloneElement(children, undefined,
      <MarkdownChildren autoSize={autoSize} nowrap={nowrap} protectedMath={protectedMath} spacedLines={spacedLines}>
        {children.props.children}
      </MarkdownChildren>);
  }
  return children;
}

const loggedMathSources = new Set<string>();

function logMathRender(source: string, markdown: boolean, mathTokens: number) {
  if (!import.meta.env.DEV || !source.includes("#math:") || loggedMathSources.has(source)) return;
  loggedMathSources.add(source);
  const details = { markdown, mathTokens, source };
  if (mathTokens === 0) console.error("[GetGo Tools][MathText] Math marker was not parsed", details);
  else console.info("[GetGo Tools][MathText] Rendering math tokens", details);
}

const MarkdownContext = createContext<({
  protectedMath: ProtectedMarkdownMath;
} & MathPresentationProps & Pick<MathTextProps, "spacedLines" | "renderAssetImage">) | null>(null);

const markdownComponents: Components = {
  p: function MarkdownParagraph({ children, node: _node, ...props }) {
    const context = useContext(MarkdownContext);
    return <p {...props}>{context ? <MarkdownChildren {...context}>{children}</MarkdownChildren> : children}</p>;
  },
  li: function MarkdownListItem({ children, node: _node, ...props }) {
    const context = useContext(MarkdownContext);
    const normalizedChildren = Array.isArray(children)
      ? children.filter(child => typeof child !== "string" || !/^\s*\n\s*$/u.test(child))
      : children;
    return <li {...props}>{context ? <MarkdownChildren {...context}>{normalizedChildren}</MarkdownChildren> : normalizedChildren}</li>;
  },
  table: ({ node: _node, ...props }) => <div className="getgo-markdown-table-scroll"><table {...props} /></div>,
  th: function MarkdownHeaderCell({ children, node: _node, ...props }) {
    const context = useContext(MarkdownContext);
    return <th {...props} scope="col">{context ? <MarkdownChildren {...context}>{children}</MarkdownChildren> : children}</th>;
  },
  td: function MarkdownCell({ children, node: _node, ...props }) {
    const context = useContext(MarkdownContext);
    return <td {...props}>{context ? <MarkdownChildren {...context}>{children}</MarkdownChildren> : children}</td>;
  },
  img: function MarkdownImage({ node: _node, src, alt, ...props }) {
    const renderAssetImage = useContext(MarkdownContext)?.renderAssetImage;
    return renderAssetImage && typeof src === "string" && src.startsWith("asset:")
      ? <>{renderAssetImage(src, alt ?? "")}</>
      : <img {...props} src={src} alt={alt} />;
  },
};

function MarkdownContent({ value, ...presentation }: { value: string } & Pick<MathTextProps, "spacedLines" | "renderAssetImage"> & MathPresentationProps) {
  const protectedMath = protectMarkdownMath(value);
  logMathRender(value, true, protectedMath.formulas.size);
  return <div className="getgo-markdown">
    <MarkdownContext.Provider value={{ ...presentation, protectedMath }}>
      <ReactMarkdown
        urlTransform={(url, key) => key === "src" && presentation.renderAssetImage && url.startsWith("asset:") ? url : defaultUrlTransform(url)}
        components={markdownComponents}
        remarkPlugins={[remarkGfm, markdownTableBorders]}
        rehypePlugins={[formatMarkdownTables]}
      >{protectedMath.markdown}</ReactMarkdown>
    </MarkdownContext.Provider>
  </div>;
}

function DisplayMath({ html, style, nowrap = false, autoSize = false }: {
  html: string;
  style: CSSProperties;
} & MathPresentationProps) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    if (!autoSize) {
      if (typeof style.fontSize === "number") container.style.fontSize = `${style.fontSize}px`;
      else if (typeof style.fontSize === "string") container.style.fontSize = style.fontSize;
      else container.style.removeProperty("font-size");
      return;
    }
    const baseFontSize = Number.parseFloat(getComputedStyle(container).fontSize);
    let lastAvailableWidth = -1;
    let cancelled = false;
    const fit = (force = false) => {
      const availableWidth = container.clientWidth;
      if (!force && availableWidth === lastAvailableWidth) return;
      lastAvailableWidth = availableWidth;
      container.style.fontSize = `${baseFontSize}px`;
      const formula = container.querySelector<HTMLElement>(".katex-display > .katex");
      if (!formula) return;
      const contentWidth = Math.max(formula.scrollWidth, formula.getBoundingClientRect().width);
      const scale = calculateMathFitScale(availableWidth, contentWidth);
      container.style.fontSize = `${baseFontSize * scale}px`;
    };
    fit(true);
    void document.fonts?.ready.then(() => {
      if (!cancelled) fit(true);
    });
    const observer = new ResizeObserver(() => fit());
    observer.observe(container.parentElement ?? container);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [autoSize, html, style.fontSize]);

  return <span
    ref={ref}
    className={`getgo-math-block ${nowrap ? "getgo-math-nowrap" : "getgo-math-wrap"}`}
    dangerouslySetInnerHTML={{ __html: html }}
    style={style}
  />;
}

export function MathText({
  value,
  markdown = false,
  nowrap = false,
  autoSize = false,
  spacedLines = false,
  renderAssetImage,
}: MathTextProps) {
  const source = String(value ?? "");
  // Markdown must own the complete document. Splitting it around inline math
  // creates separate block containers and forces otherwise-inline formulas
  // onto new lines. MarkdownChildren delegates each text node back here with
  // markdown disabled, where raw/canonical math is rendered inline.
  if (markdown && !source.includes("#md:"))
    return <MarkdownContent renderAssetImage={renderAssetImage} autoSize={autoSize} nowrap={nowrap} spacedLines={spacedLines} value={source} />;
  const segments = parseMathText(value);
  logMathRender(source, markdown, segments.filter(segment => segment.type === "math").length);
  return <>{segments.map((segment, index) => {
    if (segment.type === "text") {
      if (markdown) return <MarkdownContent renderAssetImage={renderAssetImage} autoSize={autoSize} key={`markdown-text-${index}`} nowrap={nowrap} spacedLines={spacedLines} value={segment.value} />;
      return <span className="getgo-text-preserve-lines" key={`text-${index}`}>{segment.value}</span>;
    }
    if (segment.type === "markdown") {
      return <MarkdownContent renderAssetImage={renderAssetImage} autoSize={autoSize} key={`markdown-${index}`} nowrap={nowrap} spacedLines={spacedLines} value={segment.value.markdown} />;
    }
    const style: CSSProperties = {
      ...(segment.value.inline ? {} : { display: "block" }),
      ...(segment.value.fontSize ? { fontSize: segment.value.fontSize } : {}),
      ...(segment.value.color ? { color: segment.value.color } : {}),
    };
    // Nested |, ( ) and \{ \} are sized at render time, like a printed paper; stored LaTeX stays plain.
    const renderedLatex = normalizeInlineFractionStyle(sizeNestedDelimiters(segment.value.latex), segment.value.inline);
    const html = katex.renderToString(renderedLatex, {
      displayMode: !segment.value.inline,
      throwOnError: false,
      strict: "warn",
    });
    if (!segment.value.inline) {
      return <DisplayMath autoSize={autoSize} html={html} key={`${segment.value.latex}-${index}`} nowrap={nowrap} style={style} />;
    }
    return <span
      className={`getgo-math-inline ${nowrap ? "getgo-math-nowrap" : "getgo-math-wrap"}`}
      dangerouslySetInnerHTML={{ __html: html }}
      key={`${segment.value.latex}-${index}`}
      style={style}
    />;
  })}</>;
}
