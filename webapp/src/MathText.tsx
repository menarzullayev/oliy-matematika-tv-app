import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { splitMath } from "@malakapro/shared";

/**
 * Matn + LaTeX (`\( ... \)`, `\[ ... \]`) ko'rsatgich (DEF-007).
 * Xavfsizlik: oddiy matn React orqali escape qilinadi; faqat KaTeX chiqishi (trust:false — \href/\url
 * va HTML-in-math yopiq) innerHTML bo'ladi. Xato formulada ilova yiqilmaydi — xom manba ko'rsatiladi.
 * Qator uzilishlari saqlanadi (moslashtirish savollari ro'yxat ko'rinishida).
 */
export function renderMathHtml(src: string, display: boolean): string | null {
  try {
    return katex.renderToString(src, {
      throwOnError: true,
      displayMode: display,
      trust: false,
      strict: "ignore",
      output: "htmlAndMathml",
    });
  } catch {
    return null;
  }
}

export function MathText({ text, block = false }: { text?: string | null; block?: boolean }) {
  const segs = useMemo(() => splitMath(text ?? ""), [text]);
  const Wrap = block ? "div" : "span";
  return (
    <Wrap style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      {segs.map((s, i) => {
        if (s.kind === "text") return <span key={i}>{s.value}</span>;
        const html = renderMathHtml(s.value, s.display);
        if (html === null) return <code key={i}>{s.value}</code>; // xom manba (halol), yiqilish yo'q
        return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </Wrap>
  );
}
