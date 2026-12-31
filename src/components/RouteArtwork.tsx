import { useState } from 'react';
import { Mountain, Compass } from 'lucide-react';
import type { Route } from '../../shared/types.ts';

interface RouteArtworkProps {
  route: Route;
  className?: string;
}

function DesertLandscapeSvg({ label }: { label: string }) {
  return (
    <div
      className="relative h-full w-full overflow-hidden bg-gradient-to-b from-[#EDE6D8] via-[#E4D5BC] to-[#C8A882]"
      role="img"
      aria-label={label}
    >
      <svg
        viewBox="0 0 640 480"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#DCE7E3" />
            <stop offset="55%" stopColor="#F0E3CC" />
            <stop offset="100%" stopColor="#E6C99E" />
          </linearGradient>
        </defs>
        <rect width="640" height="480" fill="url(#skyGrad)" />
        <circle cx="495" cy="148" r="46" fill="#F8E9C4" opacity="0.9" />
        {/* Distant desert ridges */}
        <path
          d="M0 280 Q110 220 230 262 T470 242 T640 268 L640 480 L0 480 Z"
          fill="#C5B39A"
        />
        <path
          d="M0 326 Q150 282 290 318 T540 296 T640 316 L640 480 L0 480 Z"
          fill="#9E896D"
        />
        {/* Midground dunes & road */}
        <path
          d="M0 370 Q180 342 360 368 T640 356 L640 480 L0 480 Z"
          fill="#6E624F"
        />
        <path
          d="M272 480 Q320 404 374 366 L388 368 Q352 414 334 480 Z"
          fill="#EDE7DC"
          opacity="0.7"
        />
        {/* Stylized Joshua Trees */}
        <g stroke="#294035" strokeLinecap="round" fill="none">
          <path d="M128 395 L128 308" strokeWidth="9" />
          <path d="M128 344 Q102 336 96 314" strokeWidth="6" />
          <path d="M128 332 Q154 322 158 302" strokeWidth="6" />
          <path d="M512 404 L512 332" strokeWidth="7" />
          <path d="M512 360 Q492 354 488 338" strokeWidth="5" />
          <path d="M512 350 Q530 344 534 326" strokeWidth="5" />
        </g>
        <g fill="#2F4E3F">
          <ellipse cx="128" cy="296" rx="18" ry="12" />
          <ellipse cx="94" cy="306" rx="13" ry="9" />
          <ellipse cx="160" cy="294" rx="13" ry="9" />
          <ellipse cx="512" cy="322" rx="14" ry="9" />
          <ellipse cx="486" cy="331" rx="10" ry="7" />
          <ellipse cx="536" cy="320" rx="10" ry="7" />
        </g>
      </svg>
    </div>
  );
}

export function RouteArtwork({ route, className = '' }: RouteArtworkProps) {
  const [failed, setFailed] = useState(false);

  if (route.imageUrl && !failed) {
    return (
      <img
        src={route.imageUrl}
        alt={`${route.origin} to ${route.destination} scenic route`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${className}`}
      />
    );
  }

  if (route.fallbackArt === 'desert') {
    return <DesertLandscapeSvg label={`${route.origin} to ${route.destination} desert route`} />;
  }

  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#E7F2EE] via-[#ECECE6] to-[#DCE4DF] text-[#0F5C4D] ${className}`}
      role="img"
      aria-label={`${route.title} illustration`}
    >
      {route.fallbackArt === 'mountain' ? (
        <Mountain className="h-9 w-9 stroke-[1.6]" />
      ) : (
        <Compass className="h-9 w-9 stroke-[1.6]" />
      )}
      <span className="mt-2 font-display text-sm font-semibold text-[#181B18]">{route.destination}</span>
    </div>
  );
}
