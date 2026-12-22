import { useId } from 'react';

type CoffeeBagProps = { id: number };

const palettes = [
  {
    bag: '#e54e27',
    edge: '#a92e1b',
    light: '#ff9363',
    ink: '#54251c',
    art: '#f5d89c',
    artShade: '#bd5935',
    seal: '#f5d89c',
  },
  {
    bag: '#7350a0',
    edge: '#49316e',
    light: '#b39ad2',
    ink: '#33244b',
    art: '#eee0c3',
    artShade: '#9875b1',
    seal: '#eee0c3',
  },
  {
    bag: '#183b58',
    edge: '#10283f',
    light: '#63849a',
    ink: '#102b42',
    art: '#e8d5a8',
    artShade: '#47718a',
    seal: '#e8d5a8',
  },
  {
    bag: '#315c3e',
    edge: '#203c2b',
    light: '#83a375',
    ink: '#20372a',
    art: '#e9dba9',
    artShade: '#688051',
    seal: '#e9dba9',
  },
  {
    bag: '#c28237',
    edge: '#805022',
    light: '#e4b477',
    ink: '#49301b',
    art: '#f4e4c1',
    artShade: '#a76532',
    seal: '#f4e4c1',
  },
  {
    bag: '#b84e5b',
    edge: '#79303b',
    light: '#e28b8d',
    ink: '#4c2631',
    art: '#f4e1c2',
    artShade: '#984452',
    seal: '#f4e1c2',
  },
  {
    bag: '#427f7a',
    edge: '#285451',
    light: '#8fbbb0',
    ink: '#1d4442',
    art: '#eee0bd',
    artShade: '#54816c',
    seal: '#eee0bd',
  },
  {
    bag: '#d2bb78',
    edge: '#927b45',
    light: '#f0dda4',
    ink: '#493e2c',
    art: '#f7edcf',
    artShade: '#a8804c',
    seal: '#f7edcf',
  },
];

export default function CoffeeBag({ id }: CoffeeBagProps) {
  const uid = useId().replace(/:/g, '');
  const p = palettes[(Math.abs(Math.trunc(id)) - 1 + palettes.length * 100) % palettes.length];
  const bag = `bag-${uid}`;
  const shine = `shine-${uid}`;
  const shadow = `shadow-${uid}`;

  return (
    <svg
      viewBox="0 0 320 300"
      width="100%"
      role="img"
      aria-label="Mercantile specialty coffee pouch"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={bag} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={p.edge} />
          <stop offset=".09" stopColor={p.bag} />
          <stop offset=".32" stopColor={p.light} stopOpacity=".44" />
          <stop offset=".58" stopColor={p.bag} />
          <stop offset=".88" stopColor={p.bag} />
          <stop offset="1" stopColor={p.edge} />
        </linearGradient>
        <linearGradient id={shine} x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#fff" stopOpacity=".38" />
          <stop offset=".42" stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#160d0a" stopOpacity=".2" />
        </linearGradient>
        <filter id={shadow} x="-30%" y="-30%" width="160%" height="180%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <ellipse cx="161" cy="282" rx="91" ry="8" fill="#39271d" opacity=".2" filter={`url(#${shadow})`} />
      <path
        d="M88 42 98 27q2-4 8-4h107q6 0 8 4l10 15 9 19 5 190q-2 11-13 14-70 13-146 0-11-3-13-14l5-190z"
        fill={`url(#${bag})`}
        stroke={p.edge}
        strokeWidth="2"
      />
      <path d="m91 43 8-14 5 17-4 202q-7-3-7-11l-5-177z" fill={p.light} opacity=".28" />
      <path
        d="M99 30q62 7 122 0M94 39q65 8 134 0M94 47q67 7 134 0"
        fill="none"
        stroke={p.edge}
        strokeWidth="1.4"
        opacity=".62"
      />
      <path d="M103 24h108l8 13q-60 7-124 0z" fill={p.bag} stroke={p.edge} strokeWidth="1.5" />
      <path d="M107 29q50 4 99 0" fill="none" stroke={p.light} strokeWidth="2" opacity=".7" />
      <path
        d="M85 58q7 5 10 15l-2 166q-4-2-5-9zM230 58q-6 4-8 15l2 166q5-2 6-9z"
        fill={p.edge}
        opacity=".28"
      />
      <path
        d="M103 51q-7 54-2 101-5 40 1 95M216 52q7 46 2 93 6 51-1 99"
        fill="none"
        stroke={p.light}
        strokeWidth="2"
        opacity=".2"
      />
      <path d="M94 242q64 9 132 0l-2 13q-63 13-128 0z" fill={p.edge} opacity=".28" />
      <path
        d="M88 42 98 27q2-4 8-4h107q6 0 8 4l10 15 9 19 5 190q-2 11-13 14-70 13-146 0-11-3-13-14l5-190z"
        fill={`url(#${shine})`}
      />
      <text
        x="160"
        y="73"
        textAnchor="middle"
        fill={p.art}
        fontFamily="Fraunces, Georgia, serif"
        fontSize="23"
        fontWeight="650"
        letterSpacing="-.8"
      >
        Mercantile
      </text>
      <path d="M126 80h68" stroke={p.art} strokeWidth=".7" opacity=".7" />
      <text
        x="160"
        y="91"
        textAnchor="middle"
        fill={p.art}
        fontFamily="Arial, sans-serif"
        fontSize="5.5"
        letterSpacing="2.2"
      >
        COFFEE ROASTERS · EST. 2018
      </text>
      <g transform="translate(101 103)">
        <path d="M0 0h118v112H0z" fill={p.art} />
        <path d="M0 0h118v112H0z" fill="none" stroke={p.ink} strokeWidth="1" />
        <path
          d="M4 82 27 51l13 14 21-34 19 24 12-11 22 30v34H4z"
          fill={p.artShade}
          stroke={p.ink}
          strokeWidth="1.1"
        />
        <path
          d="m27 51 7 9-8-3-7 7 8-12m34-21 10 17-11-7-9 8 10-18m33 18 8 12-9-5-8 8 9-15"
          fill={p.art}
          stroke={p.ink}
          strokeWidth=".8"
        />
        <path d="M4 84q18-12 37 0t38 0 35 0v24H4z" fill={p.ink} />
        <path
          d="M5 91q18-9 37 0t37 0 35 0M5 98q16-8 34 0t36 0 39 0"
          fill="none"
          stroke={p.art}
          strokeWidth="1.3"
        />
        <path
          d="M9 76q5-9 10 0m74 4q5-10 10 0M15 69l2-5 2 5m80 4 2-5 2 5"
          fill="none"
          stroke={p.ink}
          strokeWidth="1.2"
        />
        <circle cx="91" cy="20" r="12" fill={p.artShade} stroke={p.ink} strokeWidth="1" />
        <path d="M82 26q9-6 18 0" fill="none" stroke={p.art} strokeWidth="1" />
        <path d="M9 104h100" stroke={p.art} strokeWidth=".7" />
      </g>
      <text
        x="160"
        y="226"
        textAnchor="middle"
        fill={p.art}
        fontFamily="Arial, sans-serif"
        fontSize="5"
        letterSpacing="1.8"
      >
        SINGLE ORIGIN · SMALL BATCH
      </text>
      <text
        x="160"
        y="239"
        textAnchor="middle"
        fill={p.art}
        fontFamily="Fraunces, Georgia, serif"
        fontSize="8"
        letterSpacing="1.5"
      >
        WHOLE BEAN COFFEE
      </text>
      <path d="M119 247h82" stroke={p.art} strokeWidth=".8" opacity=".7" />
    </svg>
  );
}
