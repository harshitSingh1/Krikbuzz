export function Flight() {
  return (
    <svg
      className="flight"
      aria-hidden="true"
      viewBox="0 0 520 290"
      fill="none"
    >
      <defs>
        <radialGradient id="red" cx=".29" cy=".19" r=".83">
          <stop stopColor="#ff927c" />
          <stop offset=".25" stopColor="#fa4048" />
          <stop offset=".62" stopColor="#df163f" />
          <stop offset=".9" stopColor="#8e0b39" />
          <stop offset="1" stopColor="#450e36" />
        </radialGradient>
        <linearGradient id="trail">
          <stop stopColor="#be9aff" stopOpacity="0" />
          <stop offset=".7" stopColor="#fcadfd" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#bf84ff" stopOpacity=".8" />
          <stop offset="1" stopColor="#a353ff" stopOpacity="0" />
        </radialGradient>
        <clipPath id="sphere">
          <circle r="70" />
        </clipPath>
        <pattern id="dots" width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r=".7" fill="#fff" opacity=".2" />
        </pattern>
      </defs>
      <circle cx="320" cy="133" r="200" fill="url(#glow)" />
      <g transform="rotate(-24 314 135)">
        {[82, 98, 118, 144].map((r, i) => (
          <ellipse
            key={r}
            cx="314"
            cy="135"
            rx={r * 1.72}
            ry={r}
            stroke="white"
            opacity={0.22 - i * 0.04}
          />
        ))}
        <path d="M-40 140L313 75V198Z" fill="url(#trail)" opacity=".24" />
        {[90, 112, 131, 157, 180].map((y, i) => (
          <path
            key={y}
            d={'M' + (i * 41 - 58) + ' ' + (y + 13) + ' L317 ' + y}
            stroke="url(#trail)"
            strokeWidth={i === 3 ? 6 : 2}
          />
        ))}
        <path
          d="M48 204h100m262-127h51M140 65h37"
          stroke="#ffbe85"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g transform="translate(314 135)" className="leather">
          <circle r="71" fill="url(#red)" stroke="#ffafc0" strokeWidth="1.5" />
          <g clipPath="url(#sphere)">
            <circle r="70" fill="url(#dots)" />
            <g transform="rotate(-16)">
              <path d="M-84 8Q0 57 84 8" stroke="#750b2c" strokeWidth="15" />
              {[-6, -3, 0, 3, 6].map((offset) => (
                <path
                  key={offset}
                  transform={'translate(0 ' + offset + ')'}
                  d="M-84 8Q0 57 84 8"
                  stroke={offset ? '#ffdfae' : '#ffbba5'}
                  strokeWidth={offset ? 1.8 : 1.1}
                  strokeDasharray={offset ? '4 2' : 'none'}
                />
              ))}
              <path
                d="M-68 -17Q-44 -62 9 -64"
                stroke="white"
                opacity=".48"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </g>
          </g>
        </g>
        <ellipse
          cx="313"
          cy="135"
          rx="200"
          ry="38"
          stroke="#fff"
          opacity=".8"
          strokeWidth="1.6"
          strokeDasharray="725 185"
          strokeDashoffset="192"
        />
        <circle cx="452" cy="162" r="5" fill="#ffdd7c" />
      </g>
      {[
        [186, 54],
        [451, 171],
        [208, 220],
        [426, 36],
      ].map(([x, y]) => (
        <path
          key={x}
          transform={'translate(' + x + ' ' + y + ')'}
          d="M0-9L2-2L9 0L2 2L0 9L-2 2L-9 0L-2-2Z"
          fill="#fff5cd"
        />
      ))}
    </svg>
  );
}
