// The mascot: a small painted tempo (three-wheeler goods carrier) seen from the side, facing right.
// Its window is its eye. Four moods: driving, stuck (flat tyre), delivered (happy) and asleep.
// Colours are the same values as the CSS tokens; SVG attributes cannot read CSS variables.
const INK = '#1b1510'
const MARIGOLD = '#f5b400'
const VERMILION = '#d9381e'
const BLUE = '#1f4fb5'

export type TempoMood = 'driving' | 'stuck' | 'delivered' | 'asleep'

export function Tempo({ mood = 'driving', width = 64, label }: { mood?: TempoMood; width?: number; label?: string }) {
  const stuck = mood === 'stuck'
  return (
    <svg
      className={'tempo t-' + mood}
      width={width}
      height={Math.round((width * 104) / 176)}
      viewBox="-16 -2 176 104"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {mood === 'driving' && (
        <g stroke={INK} strokeWidth="4" className="t-speed">
          <path d="M-12 40H0M-14 54H-3M-10 66H2" />
        </g>
      )}

      {/* With a flat front tyre the whole tempo tips forward over the back wheel. */}
      <g transform={stuck ? 'rotate(4 40 100)' : undefined}>
        <g className="t-body">
          {/* Cargo box, painted with a border and a flower */}
          <rect x="8" y="22" width="86" height="52" rx="7" fill={VERMILION} stroke={INK} strokeWidth="5" />
          <rect x="16" y="30" width="70" height="36" rx="3" fill="none" stroke={MARIGOLD} strokeWidth="3.5" />
          <g fill={MARIGOLD}>
            {[0, 60, 120, 180, 240, 300].map((a) => (
              <circle key={a} cx={51 + 8 * Math.cos((a * Math.PI) / 180)} cy={48 + 8 * Math.sin((a * Math.PI) / 180)} r="4.6" />
            ))}
          </g>
          <circle cx="51" cy="48" r="3.6" fill="#fff" />

          {/* Cab with its eye, mouth and headlight */}
          <path d="M94 74V32Q94 22 104 22H114Q136 22 145 44Q150 56 150 70V74Z" fill={BLUE} stroke={INK} strokeWidth="5" />
          <rect x="100" y="30" width="24" height="24" rx="9" fill="#fff" stroke={INK} strokeWidth="4" />
          <Eye mood={mood} />
          <Mouth mood={mood} />
          <circle cx="146" cy="67" r="3.6" fill={MARIGOLD} stroke={INK} strokeWidth="2.5" />
          <rect x="6" y="72" width="146" height="9" rx="4.5" fill={INK} />
        </g>
        <Wheel x={40} />
      </g>
      {stuck ? (
        <g>
          <ellipse cx="131" cy="94" rx="15" ry="6.5" fill={INK} />
          <circle cx="131" cy="93" r="4" fill={MARIGOLD} />
        </g>
      ) : (
        <Wheel x={130} />
      )}

      {mood === 'stuck' && <path d="M104 2C104 2 110 10 110 13A6 6 0 0 1 98 13C98 10 104 2 104 2Z" fill="#fff" stroke={INK} strokeWidth="2.5" />}
      {mood === 'delivered' && (
        <path d="M140 0Q142 8 150 10Q142 12 140 20Q138 12 130 10Q138 8 140 0Z" fill={MARIGOLD} stroke={INK} strokeWidth="2.5" />
      )}
      {mood === 'asleep' && (
        <g fill="none" stroke={INK} strokeWidth="3" className="t-zz">
          <path d="M126 8h9l-9 10h9" />
          <path d="M140 0h6l-6 7h6" />
        </g>
      )}
    </svg>
  )
}

function Eye({ mood }: { mood: TempoMood }) {
  if (mood === 'delivered') return <path d="M105 45Q112 35 119 45" fill="none" stroke={INK} strokeWidth="4" />
  if (mood === 'asleep') return <path d="M105 41Q112 48 119 41" fill="none" stroke={INK} strokeWidth="4" />
  return (
    <g>
      {mood === 'stuck' && <path d="M100 25L120 20" stroke={INK} strokeWidth="4" />}
      <circle cx={mood === 'stuck' ? 113 : 116} cy={mood === 'stuck' ? 45 : 42} r="6.5" fill={INK} />
      <circle cx={mood === 'stuck' ? 115 : 118.5} cy={mood === 'stuck' ? 42.5 : 39.5} r="2.2" fill="#fff" />
    </g>
  )
}

function Mouth({ mood }: { mood: TempoMood }) {
  if (mood === 'delivered') return <path d="M125 59Q132 70 141 58Z" fill={INK} stroke={INK} strokeWidth="2.5" />
  if (mood === 'stuck') return <ellipse cx="133" cy="63" rx="3" ry="3.6" fill={INK} />
  if (mood === 'asleep') return <path d="M128 63Q132 65 137 63" fill="none" stroke={INK} strokeWidth="3" />
  return <path d="M126 60Q132 66 139 59" fill="none" stroke={INK} strokeWidth="3.5" />
}

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 88)`}>
      <g className="t-wheel">
        <circle r="12" fill={INK} />
        <circle r="5.5" fill={MARIGOLD} />
        <path d="M-5.5 0H5.5" stroke={INK} strokeWidth="2" />
      </g>
    </g>
  )
}
