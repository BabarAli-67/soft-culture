import { forwardRef, type SVGProps } from "react";
import { LOGO } from "./logo-paths";

/**
 * Soft Culture wordmark, rendered from the traced logo glyphs.
 *
 * Every glyph is its own <path data-glyph="…"> with transform-box: fill-box,
 * so motion code can stamp / squash / drip individual letters. The bean-cup
 * "O" is tagged data-glyph="o" and the dripping T as data-glyph="drip".
 */

const ROW_SPLIT = 4; // glyphs 0-3 = SOFT, 4-10 = CULTURE
const O_INDEX = 1;
const DRIP_INDEX = 7; // the T in CULTURE carries the drip

// stacked lock-up geometry (from the trace)
const ROW1_BASELINE = 139;
const ROW2_BASELINE = 235;
const ROW2_LEFT = 8;
const ROW1_RIGHT = 475;
const ROW2_SCALE = 107 / 80; // CULTURE is set smaller in the stacked lock-up

type Variant = "stacked" | "inline";

type WordmarkProps = Omit<SVGProps<SVGSVGElement>, "ref"> & {
  variant?: Variant;
  title?: string;
};

function glyphName(i: number) {
  if (i === O_INDEX) return "o";
  if (i === DRIP_INDEX) return "drip";
  return String(i);
}

export const Wordmark = forwardRef<SVGSVGElement, WordmarkProps>(function Wordmark(
  { variant = "stacked", title = "Soft Culture", className, ...rest },
  ref,
) {
  const { glyphs } = LOGO.wordmark;
  const row1 = glyphs.slice(0, ROW_SPLIT);
  const row2 = glyphs.slice(ROW_SPLIT);

  const inlineGap = 34;
  const row2Transform =
    variant === "inline"
      ? `translate(${ROW1_RIGHT + inlineGap} ${ROW1_BASELINE}) scale(${ROW2_SCALE}) translate(${-ROW2_LEFT} ${-ROW2_BASELINE})`
      : undefined;
  const viewBox = variant === "inline" ? "30 2 1150 182" : "4 4 506 264";

  const renderGlyph = (g: (typeof glyphs)[number], i: number) => (
    <path
      key={i}
      d={g.d}
      data-glyph={glyphName(i)}
      fillRule="evenodd"
      style={{ transformBox: "fill-box", transformOrigin: "50% 100%" }}
    />
  );

  return (
    <svg
      ref={ref}
      viewBox={viewBox}
      role="img"
      aria-label={title}
      fill="currentColor"
      className={className}
      {...rest}
    >
      <title>{title}</title>
      <g data-row="1">{row1.map((g, i) => renderGlyph(g, i))}</g>
      <g data-row="2" transform={row2Transform}>
        {row2.map((g, i) => renderGlyph(g, i + ROW_SPLIT))}
      </g>
    </svg>
  );
});

export function Emblem({
  title = "Soft Culture emblem",
  className,
  ...rest
}: SVGProps<SVGSVGElement> & { title?: string }) {
  const g = LOGO.emblem.glyphs[0];
  return (
    <svg
      viewBox={`${g.x - 2} ${g.y - 2} ${g.w + 4} ${g.h + 4}`}
      role="img"
      aria-label={title}
      fill="currentColor"
      className={className}
      {...rest}
    >
      <title>{title}</title>
      <path d={g.d} fillRule="evenodd" />
    </svg>
  );
}

/** Just the bean-cup "O" from the wordmark (no drip) — handy as a bullet/separator. */
export function BeanMark({ className, ...rest }: SVGProps<SVGSVGElement>) {
  const g = LOGO.wordmark.glyphs[O_INDEX];
  return (
    <svg
      viewBox={`${g.x - 1} ${g.y - 1} ${g.w + 2} ${g.h + 2}`}
      aria-hidden="true"
      fill="currentColor"
      className={className}
      {...rest}
    >
      <path d={g.d} fillRule="evenodd" />
    </svg>
  );
}
