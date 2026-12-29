import { cloneElement, createContext, Fragment, isValidElement, useContext, type CSSProperties, type ReactNode } from "react";
import "katex/dist/katex.min.css";
import "@tnp/getgo-logics/styles/question-markdown.css";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { markdownTableBorders, formatMarkdownTables } from "./markdownTableBorders";
import { parseMathText, sizeNestedDelimiters } from "@tnp/getgo-logics/quiz-builder";
import { normalizeInlineFractionStyle } from "./mathFit";
import { protectMarkdownMath, trimBesideMathBlock, type ProtectedMarkdownMath } from "./markdownMath";
import { DisplayMath } from "./DisplayMath";
import { InlineMath } from "./InlineMath";

export type MathTextProps = {
  value: unknown;
  markdown?: boolean;
  nowrap?: boolean;
  spacedLines?: boolean;
  renderAssetImage?: (reference: string, alt: string) => ReactNode;
};

type MathPresentationProps = Pick<MathTextProps, "nowrap">;

/** Holds only blocks, so the line breaks between its children are Markdown source layout, not text to show. */
const blockContainers = new Set(["ul", "ol", "blockquote"]);
const isBlankLine = (child: ReactNode) => typeof child === "string" && /^\s*\n\s*$/u.test(child);

function MarkdownChildren({
  children,
  protectedMath,
  nowrap,
  spacedLines,
}: { children: ReactNode; protectedMath: ProtectedMarkdownMath; spacedLines?: boolean } & MathPresentationProps) {
  if (typeof children === "string") {
    const markerPattern = /(GETGOMATHPLACEHOLDER\d+TOKEN)/g;
    const parts = children.split(markerPattern).filter(Boolean);
    const isBlock = (part: string | undefined) => part !== undefined && protectedMath.formulas.get(part)?.inline === false;
    return <>{parts.map((source, index) => {
      const formula = protectedMath.formulas.get(source);
      const part = formula ? source : trimBesideMathBlock(source, isBlock(parts[index - 1]), isBlock(parts[index + 1]));
      if (!part) return null;
      if (formula) return <MathText key={index} markdown={false} nowrap={nowrap} value={`#math:${JSON.stringify(formula)}#`} />;
      // All formulas are placeholders by now, and Markdown has turned "\$" into "$": reading it again would find false ones.
      if (!spacedLines || !part.includes("\n")) return <span className="getgo-text-preserve-lines" key={index}>{part}</span>;
      const lines = part.split("\n");
      return <Fragment key={index}>{lines.map((line, lineIndex) => <Fragment key={lineIndex}>
        {line && <span className="getgo-text-preserve-lines">{line}</span>}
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
      return <MarkdownChildren key={index} nowrap={nowrap} protectedMath={protectedMath} spacedLines={spacedLines}>{normalizedChild}</MarkdownChildren>;
    })}</>;
  }
  if (isValidElement<{ children?: ReactNode }>(children)) {
    // Custom Markdown components process their own children. Wrapping them
    // again (for example a paragraph inside a loose list item) feeds a
    // MarkdownChildren element back into itself indefinitely.
    if (typeof children.type !== "string") return children;
    if (children.type === "code" || children.type === "pre" || children.props.children === undefined) return children;
    const nested = children.props.children;
    const content = blockContainers.has(children.type) && Array.isArray(nested)
      ? nested.filter(child => !isBlankLine(child))
      : nested;
    return cloneElement(children, undefined,
      <MarkdownChildren nowrap={nowrap} protectedMath={protectedMath} spacedLines={spacedLines}>
        {content}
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
      ? children.filter(child => !isBlankLine(child))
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

export function MathText({
  value,
  markdown = false,
  nowrap = false,
  spacedLines = false,
  renderAssetImage,
}: MathTextProps) {
  const source = String(value ?? "");
  // Markdown must own the complete document. Splitting it around inline math
  // creates separate block containers and forces otherwise-inline formulas
  // onto new lines. MarkdownChildren delegates each text node back here with
  // markdown disabled, where raw/canonical math is rendered inline.
  if (markdown && !source.includes("#md:"))
    return <MarkdownContent renderAssetImage={renderAssetImage} nowrap={nowrap} spacedLines={spacedLines} value={source} />;
  const segments = parseMathText(value);
  logMathRender(source, markdown, segments.filter(segment => segment.type === "math").length);
  return <>{segments.map((segment, index) => {
    if (segment.type === "text") {
      if (markdown) return <MarkdownContent renderAssetImage={renderAssetImage} key={`markdown-text-${index}`} nowrap={nowrap} spacedLines={spacedLines} value={segment.value} />;
      const [previous, next] = [segments[index - 1], segments[index + 1]];
      const text = trimBesideMathBlock(segment.value,
        previous?.type === "math" && !previous.value.inline, next?.type === "math" && !next.value.inline);
      return <span className="getgo-text-preserve-lines" key={`text-${index}`}>{text}</span>;
    }
    if (segment.type === "markdown") {
      return <MarkdownContent renderAssetImage={renderAssetImage} key={`markdown-${index}`} nowrap={nowrap} spacedLines={spacedLines} value={segment.value.markdown} />;
    }
    const style: CSSProperties = {
      ...(segment.value.inline ? {} : { display: "block" }),
      ...(segment.value.fontSize ? { fontSize: segment.value.fontSize } : {}),
      ...(segment.value.color ? { color: segment.value.color } : {}),
    };
    // Nested |, ( ) and \{ \} are sized at render time, like a printed paper; stored LaTeX stays plain.
    const renderedLatex = normalizeInlineFractionStyle(sizeNestedDelimiters(segment.value.latex), segment.value.inline);
    if (segment.value.inline)
      return <InlineMath key={`${segment.value.latex}-${index}`} latex={renderedLatex} nowrap={nowrap} style={style} />;
    return <DisplayMath key={`${segment.value.latex}-${index}`} latex={renderedLatex} style={style} />;
  })}</>;
}
