/** A static engraving, kept separate from balances and account details. */
const lines = Array.from({ length: 32 }, (_, i) => i);

// A scalloped loop. Rotating successively smaller copies makes the intersecting lines of the seal.
const loop = Array.from({ length: 12 }, (_, i) => {
  const point = (radius: number, step: number) => {
    const angle = ((i + step) * Math.PI) / 6;
    return `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
  };
  return `C${point(66, 0.25)} ${point(49, 0.25)} ${point(49, 0.5)} S${point(66, 0.75)} ${point(66, 1)}`;
}).join(" ");

export function Banknote() {
  return (
    <svg className="banknote" viewBox="0 0 400 166" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="ink">
          <stop stopColor="#2b34b5" />
          <stop offset="1" stopColor="#db4527" />
        </linearGradient>
        <pattern id="weave" width="12" height="8" patternUnits="userSpaceOnUse">
          <path
            d="M0 0L12 8M0 8L12 0M-6 0L6 8L18 0M-6 8L6 0L18 8"
            stroke="white"
            strokeWidth=".7"
          />
        </pattern>
        <mask id="trim">
          <rect width="400" height="8" fill="url(#weave)" />
        </mask>
        <g id="edge" fill="url(#ink)">
          <rect width="400" height="8" mask="url(#trim)" />
          <path d="M0 0H400V.6H0ZM0 7.4H400V8H0Z" />
        </g>
        <path id="loop" d={`M66 0 ${loop}Z`} />
      </defs>
      <use href="#edge" y="5" />
      <use href="#edge" y="153" />
      <g stroke="url(#ink)" strokeWidth=".7">
        {lines.map((i) => {
          const y = (i - (lines.length - 1) / 2) * 3.3;
          return (
            <path
              key={i}
              d={`M188 ${83 + y} Q225 ${83 + y * 0.6} 269 ${83 - y * 0.6}
                  M312 ${83 + y * 0.5} Q370 ${83 - y * 0.85} 400 ${83 + y}`}
            />
          );
        })}
      </g>
      <path
        d="M182 16V151"
        stroke="#8dc4b4"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeDasharray=".1 8"
      />
      <g transform="translate(295 83)">
        <circle r="58" fill="var(--paper)" />
        {lines.map((i) => (
          <use
            key={i}
            href="#loop"
            stroke="url(#ink)"
            strokeWidth=".85"
            transform={`rotate(${i * 2.85}) scale(${1 - i * 0.016})`}
          />
        ))}
        <g fill="currentColor" transform="translate(-15 -15) scale(.235)">
          <path d="M0 62a57 62 0 0 1 114 0H81C81 25 74 7 57 7S33 25 33 62Z" />
          <path d="M14 66h33c0 37 7 55 24 55s24-18 24-55h33a57 62 0 0 1-114 0Z" />
        </g>
      </g>
    </svg>
  );
}
