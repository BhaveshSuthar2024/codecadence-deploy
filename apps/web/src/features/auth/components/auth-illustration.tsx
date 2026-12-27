interface AuthIllustrationProps {
  className?: string;
}

/** A minimal illustration of steady progress: one person climbing a staircase. */
export function AuthIllustration({ className }: AuthIllustrationProps) {
  const steps = [0, 1, 2, 3, 4];

  return (
    <svg
      viewBox="10 0 480 290"
      className={className}
      role="img"
      aria-label="A person walking up a staircase of small steps"
    >
      {/* Steps */}
      {steps.map((i) => (
        <rect
          key={i}
          x={60 + i * 76}
          y={250 - i * 14}
          width="76"
          height={20 + i * 14}
          rx="3"
          fill="#EADFCC"
        />
      ))}
      <rect x="60" y="270" width="380" height="2" fill="#E0D6C4" />

      {/* Person, feet on the third step */}
      <g transform="translate(250 222)" strokeLinecap="round" strokeLinejoin="round">
        {/* back arm */}
        <polyline points="-3,-96 -10,-76 -14,-58" fill="none" stroke="#D9781A" strokeWidth="8" />
        <circle cx="-14" cy="-56" r="4.5" fill="#E8B995" />
        {/* back leg */}
        <polyline points="-1,-62 -12,-30 -22,-5" fill="none" stroke="#2B2B2B" strokeWidth="11" />
        <ellipse cx="-24" cy="-3" rx="8" ry="4" fill="#202020" />
        {/* torso */}
        <rect x="-11" y="-104" width="22" height="48" rx="10" fill="#F28C28" />
        {/* front leg */}
        <polyline points="1,-62 10,-32 14,-5" fill="none" stroke="#2B2B2B" strokeWidth="11" />
        <ellipse cx="19" cy="-3" rx="8" ry="4" fill="#202020" />
        {/* head */}
        <circle cx="1" cy="-116" r="11" fill="#E8B995" />
        <path d="M-10 -114 C-12 -128 10 -132 12 -119 C6 -122 0 -121 -10 -114Z" fill="#202020" />
        {/* front arm */}
        <polyline points="4,-96 12,-78 20,-64" fill="none" stroke="#F28C28" strokeWidth="8" />
        <circle cx="21" cy="-62" r="4.5" fill="#E8B995" />
      </g>
    </svg>
  );
}
