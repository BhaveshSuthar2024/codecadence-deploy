interface RegisterIllustrationProps {
  className?: string;
}

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const DONE = 5;

/** A week of daily sessions above a laptop: consistency, shown plainly. */
export function RegisterIllustration({ className }: RegisterIllustrationProps) {
  return (
    <svg
      viewBox="0 0 480 262"
      className={className}
      role="img"
      aria-label="A week of daily coding sessions, five of them completed, above a laptop"
    >
      {/* Week strip */}
      {DAYS.map((day, i) => {
        const x = 60 + i * 56;
        const done = i < DONE;
        return (
          <g key={i}>
            <rect
              x={x}
              y="14"
              width="40"
              height="40"
              rx="9"
              fill={done ? "#F28C28" : "#F3EBDD"}
              stroke={done ? "none" : "#E0D6C4"}
              strokeWidth="1.5"
            />
            {done && (
              <path
                d={`M${x + 11} 34 l6 6 l12 -13`}
                fill="none"
                stroke="#202020"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            <text x={x + 20} y="74" textAnchor="middle" fontSize="12" fill="#6B6B6B" fontFamily="inherit">
              {day}
            </text>
          </g>
        );
      })}

      {/* Plant */}
      <path d="M426 244 C422 222 430 206 444 196 C448 218 442 236 426 244Z" fill="#8FA682" />
      <path d="M426 244 C420 230 410 222 396 218 C398 232 410 242 426 244Z" fill="#7A936C" />

      {/* Mug */}
      <rect x="78" y="220" width="22" height="24" rx="4" fill="#8C6A45" />
      <path d="M100 226 h6 a6 6 0 0 1 0 12 h-6" fill="none" stroke="#8C6A45" strokeWidth="3" />

      {/* Laptop */}
      <rect x="150" y="98" width="180" height="116" rx="8" fill="#FFFFFF" stroke="#E0D6C4" strokeWidth="2" />
      <rect x="170" y="120" width="64" height="8" rx="4" fill="#F28C28" />
      <rect x="170" y="138" width="116" height="8" rx="4" fill="#D8CDB9" />
      <rect x="190" y="156" width="88" height="8" rx="4" fill="#D8CDB9" />
      <rect x="190" y="174" width="56" height="8" rx="4" fill="#202020" opacity="0.8" />
      <rect x="170" y="192" width="40" height="8" rx="4" fill="#D8CDB9" />
      <path d="M126 214 H354 L344 244 H136 Z" fill="#EADFCC" />
      <rect x="0" y="244" width="480" height="2" fill="#E0D6C4" />
    </svg>
  );
}
