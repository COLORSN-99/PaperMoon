import React from "react";

export type EngravingMotif = "astrolabe" | "reticle" | "orbital" | "grid";

interface NousStagePlateProps {
  indexTag: string;
  eyebrowRight?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  motif?: EngravingMotif;
  children?: React.ReactNode;
}

/**
 * Nous Research / Hermes Agent Electric Cobalt Engraving Plate
 * Combines a solid cobalt print surface, fine geometric engraving rays,
 * halftone edge texture, and sharp architectural drafting registration marks.
 */
export const NousStagePlate: React.FC<NousStagePlateProps> = ({
  indexTag,
  eyebrowRight,
  title,
  subtitle,
  actions,
  motif = "astrolabe",
  children,
}) => {
  return (
    <section className="hermes-cobalt-plate px-6 py-5">
      {/* Right-aligned geometric engraving watermark (echoes Hermes radiating linework) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 360 180"
        fill="none"
        className="pointer-events-none absolute right-0 top-0 h-full w-[360px] opacity-90 select-none"
      >
        {/* Subtle right-edge halftone dot field */}
        <defs>
          <pattern
            id={`nous-dots-${motif}`}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1.5" cy="1.5" r="0.8" fill="rgba(242,243,248,0.16)" />
          </pattern>
          <linearGradient id={`nous-fade-${motif}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="white" stopOpacity="0" />
            <stop offset="100%" stopColor="white" stopOpacity="1" />
          </linearGradient>
          <mask id={`nous-mask-${motif}`}>
            <rect width="360" height="180" fill={`url(#nous-fade-${motif})`} />
          </mask>
        </defs>

        <rect
          x="140"
          y="0"
          width="220"
          height="180"
          fill={`url(#nous-dots-${motif})`}
          mask={`url(#nous-mask-${motif})`}
        />

        {motif === "astrolabe" && (
          <g stroke="rgba(242,243,248,0.29)" strokeWidth="0.9">
            {/* Radiating Hermes sunbeam rays */}
            {Array.from({ length: 18 }).map((_, i) => {
              const angle = (i * 20 * Math.PI) / 180;
              const x1 = 278 + Math.cos(angle) * 28;
              const y1 = 90 + Math.sin(angle) * 28;
              const x2 = 278 + Math.cos(angle) * 140;
              const y2 = 90 + Math.sin(angle) * 140;
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
            <circle cx="278" cy="90" r="28" strokeOpacity="0.45" />
            <circle cx="278" cy="90" r="56" strokeDasharray="3 3" strokeOpacity="0.4" />
            <circle cx="278" cy="90" r="88" strokeOpacity="0.28" />
            <rect x="234" y="46" width="88" height="88" strokeOpacity="0.32" />
            <line x1="180" y1="90" x2="356" y2="90" strokeOpacity="0.3" />
            <line x1="278" y1="4" x2="278" y2="176" strokeOpacity="0.3" />
          </g>
        )}

        {motif === "reticle" && (
          <g stroke="rgba(242,243,248,0.24)" strokeWidth="0.9">
            <rect x="214" y="24" width="124" height="132" strokeDasharray="4 4" />
            <rect x="236" y="46" width="80" height="88" strokeOpacity="0.45" />
            <line x1="276" y1="8" x2="276" y2="172" />
            <line x1="186" y1="90" x2="356" y2="90" />
            <circle cx="276" cy="90" r="36" strokeOpacity="0.4" />
            <circle cx="276" cy="90" r="6" fill="rgba(237,255,69,0.55)" stroke="none" />
            <path d="M214 38 V24 H228 M324 24 H338 V38 M214 142 V156 H228 M324 156 H338 V142" strokeOpacity="0.7" strokeWidth="1.2" />
          </g>
        )}

        {motif === "orbital" && (
          <g stroke="rgba(242,243,248,0.24)" strokeWidth="0.9">
            <ellipse cx="276" cy="90" rx="92" ry="34" transform="rotate(-18 276 90)" />
            <ellipse cx="276" cy="90" rx="92" ry="34" transform="rotate(18 276 90)" />
            <circle cx="276" cy="90" r="48" strokeDasharray="2 4" />
            <circle cx="276" cy="90" r="18" strokeOpacity="0.5" />
            <line x1="168" y1="90" x2="356" y2="90" strokeOpacity="0.25" />
          </g>
        )}

        {motif === "grid" && (
          <g stroke="rgba(242,243,248,0.20)" strokeWidth="0.8">
            {Array.from({ length: 7 }).map((_, i) => (
              <line key={`v${i}`} x1={188 + i * 28} y1="0" x2={188 + i * 28} y2="180" />
            ))}
            {Array.from({ length: 6 }).map((_, i) => (
              <line key={`h${i}`} x1="160" y1={18 + i * 28} x2="360" y2={18 + i * 28} />
            ))}
            <rect x="244" y="46" width="56" height="56" stroke="rgba(242,243,248,0.48)" strokeWidth="1.1" />
          </g>
        )}
      </svg>

      {/* Top micro corner registration marks */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 left-2 w-2 h-2 border-t border-l border-white/40"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 right-2 w-2 h-2 border-b border-r border-white/40"
      />

      {/* Foreground Content */}
      <div className="relative z-10 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--hermes-plate-ink-muted)]">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: "var(--hermes-signal)" }}
                />
                {indexTag}
              </span>
              {eyebrowRight}
            </div>

            <div className="min-w-0">{title}</div>

            {subtitle && (
              <p className="text-xs text-[var(--hermes-plate-ink-muted)] max-w-2xl leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>

          {actions && (
            <div className="flex items-center gap-2 shrink-0">{actions}</div>
          )}
        </div>

        {children}
      </div>
    </section>
  );
};
