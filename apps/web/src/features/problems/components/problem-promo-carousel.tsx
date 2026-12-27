"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowLeft, ArrowRight } from "lucide-react";

const promos = [
  {
    eyebrow: "START WITH THE ESSENTIALS",
    title: "Build strong foundations",
    description: "Sharpen your array and string skills.",
    href: "/problems?topic=array",
    theme: "from-[#172d36] via-[#1e4650] to-[#397773]",
    accent: "text-[#b8f1d8]",
    artwork: "mint",
  },
  {
    eyebrow: "THINK IN PATTERNS",
    title: "Make every move count",
    description: "Find a smarter way through each challenge.",
    href: "/problems?topic=dynamic-programming",
    theme: "from-[#282044] via-[#48346b] to-[#895b8c]",
    accent: "text-[#f6c6d9]",
    artwork: "violet",
  },
  {
    eyebrow: "YOUR NEXT CHALLENGE",
    title: "Ready to level up?",
    description: "Take on a medium problem today.",
    href: "/problems?difficulty=medium",
    theme: "from-[#3c2b1d] via-[#704229] to-[#b56d3a]",
    accent: "text-[#ffe0a6]",
    artwork: "amber",
  },
  {
    eyebrow: "START WITH THE ESSENTIALS",
    title: "Build strong foundations",
    description: "Sharpen your array and string skills.",
    href: "/problems?topic=array",
    theme: "from-[#172d36] via-[#1e4650] to-[#397773]",
    accent: "text-[#b8f1d8]",
    artwork: "mint",
  },
  {
    eyebrow: "THINK IN PATTERNS",
    title: "Make every move count",
    description: "Find a smarter way through each challenge.",
    href: "/problems?topic=dynamic-programming",
    theme: "from-[#282044] via-[#48346b] to-[#895b8c]",
    accent: "text-[#f6c6d9]",
    artwork: "violet",
  },
] as const;

function BannerArtwork({
  variant,
}: {
  variant: (typeof promos)[number]["artwork"];
}) {
  if (variant === "mint") {
    return (
      <svg
        viewBox="0 0 170 140"
        fill="none"
        aria-hidden="true"
        className="h-full w-full"
      >
        <circle cx="116" cy="69" r="48" stroke="white" strokeOpacity=".2" />
        <circle cx="116" cy="69" r="34" stroke="white" strokeOpacity=".32" />
        <circle
          cx="116"
          cy="69"
          r="20"
          fill="white"
          fillOpacity=".08"
          stroke="white"
          strokeOpacity=".5"
        />
        <path
          d="M75 101 105 71l18 17 34-40"
          stroke="#B8F1D8"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="75" cy="101" r="5" fill="#B8F1D8" />
        <circle cx="105" cy="71" r="5" fill="#B8F1D8" />
        <circle cx="123" cy="88" r="5" fill="#B8F1D8" />
        <circle cx="157" cy="48" r="5" fill="#B8F1D8" />
      </svg>
    );
  }

  if (variant === "violet") {
    return (
      <svg
        viewBox="0 0 170 140"
        fill="none"
        aria-hidden="true"
        className="h-full w-full"
      >
        <path
          d="M87 18 143 50v43l-56 31-56-31V50l56-32Z"
          fill="white"
          fillOpacity=".06"
          stroke="white"
          strokeOpacity=".32"
        />
        <path
          d="m87 37 39 22v29l-39 22-39-22V59l39-22Z"
          stroke="#F6C6D9"
          strokeOpacity=".8"
          strokeWidth="2"
        />
        <path
          d="m87 56 21 12v15l-21 12-21-12V68l21-12Z"
          fill="#F6C6D9"
          fillOpacity=".18"
          stroke="#F6C6D9"
          strokeWidth="2"
        />
        <circle cx="87" cy="75" r="6" fill="#F6C6D9" />
        <path
          d="M24 28h24M122 116h28M35 111l12-12M135 31l-9 10"
          stroke="white"
          strokeOpacity=".45"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 170 140"
      fill="none"
      aria-hidden="true"
      className="h-full w-full"
    >
      <path
        d="M89 18c-27 0-48 21-48 48 0 17 9 31 22 40 6 5 9 10 9 16h34c0-6 3-11 9-16 13-9 22-23 22-40 0-27-21-48-48-48Z"
        fill="white"
        fillOpacity=".08"
        stroke="white"
        strokeOpacity=".42"
        strokeWidth="2"
      />
      <path
        d="M72 122h34M76 131h26"
        stroke="#FFE0A6"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M89 38v48m-18-18 18 18 18-18"
        stroke="#FFE0A6"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m37 39 9 8m93-8-9 8M28 75h11m101 0h11"
        stroke="white"
        strokeOpacity=".65"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ProblemPromoCarousel() {
  const railRef = useRef<HTMLDivElement>(null);

  function scrollRail(direction: -1 | 1) {
    const rail = railRef.current;
    if (!rail) return;
    const cardWidth = rail.firstElementChild?.getBoundingClientRect().width;

    rail.scrollBy({
      left: direction * (cardWidth ? cardWidth + 12 : rail.clientWidth * 0.85),
      behavior: "smooth",
    });
  }

  return (
    <section aria-label="Featured practice" className="relative mb-6">
      <div
        ref={railRef}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {promos.map((promo, index) => (
          <Link
            key={`${promo.title}-${index}`}
            href={promo.href}
            aria-label={`${promo.title}: ${promo.description}`}
            className={`group focus-ring relative flex h-[152px] w-full max-w-none shrink-0 snap-start overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br ${promo.theme} px-11 py-4 text-white shadow-sm transition duration-200 sm:h-[156px] sm:w-[320px] sm:max-w-[320px] sm:px-5 sm:py-5`}
          >
            <div className="relative z-10 flex min-w-0 flex-1 flex-col items-start">
              <span
                className={`text-[8px] font-semibold tracking-[0.12em] sm:text-[9px] sm:tracking-[0.15em] ${promo.accent}`}
              >
                {promo.eyebrow}
              </span>
              <h2 className="mt-2 max-w-[190px] text-base font-semibold leading-tight tracking-tight sm:text-lg">
                {promo.title}
              </h2>
              <p className="mt-1 max-w-[190px] text-[10px] leading-relaxed text-white/75 sm:text-[11px]">
                {promo.description}
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-semibold text-white/90">
                Explore
                <ArrowDownRight
                  className="h-3 w-3 transition-transform"
                  aria-hidden="true"
                />
              </span>
            </div>
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -right-4 top-1 h-[125px] w-[125px] opacity-55 transition-transform duration-300 group-hover:scale-105 sm:-right-2 sm:-top-1 sm:h-[145px] sm:w-[150px] sm:opacity-90 ${
                index === 1 ? "rotate-6" : ""
              }`}
            >
              <BannerArtwork variant={promo.artwork} />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/10 via-transparent to-white/[0.03]"
            />
          </Link>
        ))}
      </div>
      <button
        type="button"
        onClick={() => scrollRail(-1)}
        aria-label="Scroll banners left"
        className="focus-ring absolute left-1 top-1/2 z-20 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/30 text-white/80 opacity-70 shadow-sm backdrop-blur-sm transition hover:bg-black/50 hover:text-white hover:opacity-100 sm:left-2 sm:h-9 sm:w-9"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => scrollRail(1)}
        aria-label="Scroll banners right"
        className="focus-ring absolute right-1 top-1/2 z-20 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/30 text-white/80 opacity-70 shadow-sm backdrop-blur-sm transition hover:bg-black/50 hover:text-white hover:opacity-100 sm:right-2 sm:h-9 sm:w-9"
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </section>
  );
}
