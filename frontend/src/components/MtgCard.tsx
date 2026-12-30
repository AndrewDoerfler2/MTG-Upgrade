import { useRef, type CSSProperties, type PointerEvent } from "react";
import { usePrefersReducedMotion } from "../hooks";

type MtgCardProps = {
  name: string;
  imageUrl: string | null | undefined;
  /** Tilt strength in degrees. */
  maxTilt?: number;
  /** Show the foil sheen layer. */
  foil?: boolean;
  className?: string;
};

/**
 * A card with pointer-driven lighting: a specular glare that follows the pointer, a foil
 * sheen, and a subtle tilt. All motion is skipped when the user prefers reduced motion.
 * Pointer updates write CSS variables directly, so no React re-render happens per move.
 */
export function MtgCard({ name, imageUrl, maxTilt = 6, foil = true, className }: MtgCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  function setVars(values: Record<string, string>) {
    const el = ref.current;
    if (!el) return;
    for (const [key, value] of Object.entries(values)) el.style.setProperty(key, value);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (reduced || event.pointerType === "touch") return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    setVars({
      "--glare-x": `${(x * 100).toFixed(1)}%`,
      "--glare-y": `${(y * 100).toFixed(1)}%`,
      "--tilt-x": `${((0.5 - y) * maxTilt * 2).toFixed(2)}deg`,
      "--tilt-y": `${((x - 0.5) * maxTilt * 2).toFixed(2)}deg`
    });
  }

  function onPointerLeave() {
    setVars({ "--glare-x": "50%", "--glare-y": "30%", "--tilt-x": "0deg", "--tilt-y": "0deg" });
  }

  const style = { "--glare-x": "50%", "--glare-y": "30%" } as CSSProperties;

  return (
    <div
      ref={ref}
      className={["mtg-card", foil ? "mtg-card--foil" : "", className ?? ""].join(" ").trim()}
      style={style}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      data-reduced-motion={reduced || undefined}
    >
      <div className="mtg-card__frame">
        {imageUrl ? (
          <img className="mtg-card__image" src={imageUrl} alt={name} loading="lazy" decoding="async" />
        ) : (
          <div className="mtg-card__placeholder" role="img" aria-label={`${name} (no image)`}>
            <span>{name}</span>
          </div>
        )}
        <div className="mtg-card__glare" aria-hidden="true" />
        {foil ? <div className="mtg-card__foil" aria-hidden="true" /> : null}
      </div>
    </div>
  );
}
