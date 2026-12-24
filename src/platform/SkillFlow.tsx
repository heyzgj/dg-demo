import { useId } from 'react'

const paths = [
  'M22 97l49 24 30-15 24 12 36-18 41 20',
  'M77 73l29 14 21-10 52 26',
  'M108 142l24 12 32-16 14 7 24-12',
  'M257 110l53-26 14 7 29-14',
  'M250 137l38 19 28-14 13 6.5 42-21',
  'M275 109l37 18.5L341 113l24 12 51-25.5',
]
const iso = 'M0 -37L74 0 0 37 -74 0Z'
const face = 'M-74 0L0 37 74 0V9L0 46 -74 9Z'

export function SkillFlow() {
  const id = 'sbx' + useId().replace(/[^a-z0-9]/gi, '')
  const paint = (name: string) => 'url(#' + id + name + ')'
  const gradients = {
    ice: ['#f6fcff', '#c8e1ff', '#81affc'],
    snow: ['#ffffff', '#f5fbff', '#d3e7ff'],
    edge: ['#8bb8fe', '#d8ecff', '#578eea', '#b3d5ff'],
    plate: ['#c4f4ff', '#529eff', '#2b77ff', '#8cc5ff'],
    dark: ['#246eff', '#1246c7', '#0832b1', '#387bff'],
    blue: ['#60bcff', '#2475ff', '#1348ea', '#5b9fff'],
    rim: ['#f0fbff', '#5fbcff', '#fcffff', '#a7e9ff'],
    core: ['#bffcff', '#3be0fc', '#5ebaff'],
  }
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 440 192"
      width="100%"
      height="100%"
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <style>{`
        @media (prefers-reduced-motion: no-preference) {
          .${id}pulse {animation: ${id}move 5.2s linear infinite}
          @keyframes ${id}move {to {stroke-dashoffset:-264}}
        }`}</style>
        {Object.entries(gradients).map(([k, colors]) => (
          <linearGradient
            key={k}
            id={id + k}
            x1="0%"
            x2="100%"
            y1="0%"
            y2={['plate', 'ice', 'snow', 'blue', 'core'].includes(k) ? '70%' : '0%'}
          >
            {colors.map((c, i) => (
              <stop key={i} offset={i / (colors.length - 1)} stopColor={c} />
            ))}
          </linearGradient>
        ))}
        <pattern id={id + 'dots'} width="24" height="12" patternUnits="userSpaceOnUse">
          <g fill="#5188e3">
            <circle cx="6" cy="3" r=".72" />
            <circle cx="18" cy="9" r=".72" />
          </g>
        </pattern>
        <radialGradient id={id + 'fade'}>
          <stop stopColor="white" />
          <stop offset=".62" stopColor="white" stopOpacity=".75" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id={id + 'mask'}>
          <ellipse cx="220" cy="98" rx="224" ry="96" fill={paint('fade')} />
        </mask>
        <radialGradient id={id + 'cast'}>
          <stop stopColor="#286aff" stopOpacity=".52" />
          <stop offset="1" stopColor="#538fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + 'lit'}>
          <stop stopColor="#eaffff" />
          <stop offset=".55" stopColor="#7bf7ff" stopOpacity=".75" />
          <stop offset="1" stopColor="#96faff" stopOpacity="0" />
        </radialGradient>
        <g id={id + 'slab'} strokeWidth=".75" stroke="#7ea8ee">
          <path d="M-25 0L0 12.5 25 0V12L0 24.5 -25 12Z" fill={paint('ice')} />
          <path d="M0 12.5L25 0V12L0 24.5Z" fill="#99bffa" />
          <path d="M-25 0L0 -12.5 25 0 0 12.5Z" fill={paint('snow')} />
          <path d="M-24 1L0 13 24 1" stroke="white" />
          <path d="M-20 8l8 4" stroke="#2165e9" strokeWidth="1.7" />
          <circle cx="-5" cy="15.5" r="1" fill="#256cf5" stroke="none" />
          <circle cx="-8" cy="14" r=".9" fill="white" stroke="none" />
          {[0, 1, 2, 3].map((k) => (
            <path key={k} d={'M' + (10 + 3 * k) + ' ' + (11 - 1.5 * k) + 'v5'} stroke="#5489e7" />
          ))}
        </g>
      </defs>
      <g mask={paint('mask')}>
        <rect width="440" height="192" fill={paint('dots')} opacity=".58" />
        <g stroke="#5987dd" opacity=".2" strokeWidth=".7">
          {[-6, -4, -2, 0, 2, 4, 6].map((k) => (
            <path key={k} d={`M0 ${-12 + 24 * k}l440 220M440 ${-12 + 24 * k}L0 ${208 + 24 * k}`} />
          ))}
        </g>
      </g>
      <path
        stroke="#8bafff"
        strokeWidth=".85"
        strokeDasharray="2 3"
        d="M18 57l60 30 67-33 70 35M219 76l62-31 36 18 52-26 38 19M55 143l62 31 30-15M304 160l39 19 51-26"
      />
      {paths.map((d, i) => (
        <g key={d}>
          <path d={d} stroke="#7ca9f7" strokeWidth="1.1" />
          <path
            d={d}
            className={id + 'pulse'}
            stroke="#1c63ff"
            strokeDasharray="14 118"
            strokeWidth="1.7"
            style={{ animationDelay: -0.61 * i - 0.33 + 's' }}
          />
        </g>
      ))}
      {[
        [22, 97],
        [71, 121],
        [127, 77],
        [132, 154],
        [310, 84],
        [288, 156],
        [312, 127.5],
        [416, 99.5],
        [369, 37],
        [145, 54],
      ].map(([x, y]) => (
        <g key={x}>
          <circle cx={x} cy={y} r="5" fill="#79beff" opacity=".18" />
          <circle cx={x} cy={y} r="2.35" fill="#4284ff" stroke="white" strokeWidth=".85" />
        </g>
      ))}
      <g transform="translate(74 52)">
        <ellipse cy="38" rx="41" ry="19" fill={paint('cast')} />
        <use href={'#' + id + 'slab'} y="14" />
        <use href={'#' + id + 'slab'} />
        <path d="M-11 0L0 -5.5 11 0 0 5.5Z" stroke="#88b2f8" strokeWidth=".9" />
        <path d="M-5 0L0 -2.5 5 0 0 2.5Z" fill="#4787f4" />
      </g>
      <g transform="translate(352 45)">
        <ellipse cy="37" rx="37" ry="16" fill={paint('cast')} />
        {[22, 11, 0].map((y) => (
          <g key={y} transform={'translate(0 ' + y + ')'} strokeWidth=".8">
            <path d="M-20 0A20 9 0 0 0 20 0V9A20 9 0 0 1 -20 9Z" fill={paint('edge')} stroke="#6d9dee" />
            <ellipse rx="20" ry="9" stroke="#6f9ee7" fill={paint('snow')} />
            <path d="M-19 1A19 9 0 0 0 19 1" stroke="#fff" />
            <path d="M6 13q4-1 7-2" stroke="#125deb" strokeWidth="1.6" />
          </g>
        ))}
        <ellipse rx="14" ry="5.6" stroke="#b6d3ff" strokeWidth=".85" />
      </g>
      <g transform="translate(368 112)">
        <ellipse cy="21" rx="32" ry="16" fill={paint('cast')} />
        {[12, 6, 0].map((y) => (
          <g key={y} transform={'translate(0 ' + y + ') scale(.29)'} strokeWidth="2.7" stroke="#578ff0">
            <path d={face} fill={paint('edge')} />
            <path d={iso} fill={paint(y === 6 ? 'plate' : 'snow')} />
          </g>
        ))}
        <path d="M-9 0L0 -4.5 9 0 0 4.5Z" fill="#76a3fa" />
      </g>
      <g transform="translate(108 130) scale(.65)" stroke="#709ee7" strokeWidth="1.3">
        <path d="M-18 0L0 -9 18 0 0 9Z" fill={paint('snow')} />
        <path d="M-18 0V18L0 27V9Z" fill={paint('ice')} />
        <path d="M18 0V18L0 27V9Z" fill="#81affb" />
      </g>
      <g transform="translate(220 0)">
        <ellipse cy="133" rx="105" ry="58" fill={paint('cast')} />
        <path d="M-90 133L0 88 90 133 0 178Z" stroke="#98beff" strokeDasharray="3 4" />
        {[121, 103].map((y, i) => (
          <g key={y} transform={'translate(0 ' + y + ')'} strokeWidth=".8">
            <path d={face} fill={paint(i ? 'dark' : 'edge')} stroke={i ? '#285bee' : '#6698e8'} />
            <path d={iso} fill={paint(i ? 'plate' : 'snow')} stroke="#5591ec" />
            <path d="M-72 1L0 37 72 1" stroke="#d5f6ff" strokeWidth="1.35" />
            <path d="M-65 9l20 10" stroke={i ? '#a4ffff' : '#4279ed'} strokeWidth="1.65" />
            {[0, 1, 2].map((k) => (
              <circle key={k} cx={48 + k * 5} cy={17 - k * 2.5} r="1.2" fill={i ? '#89ebff' : 'white'} />
            ))}
          </g>
        ))}
        <path
          d="M-74 70L0 33 74 70V96L0 133 -74 96Z"
          fill={paint('plate')}
          fillOpacity=".55"
          stroke="#4599ff"
        />
        <path d="M0 33V59L-74 96M0 59L74 96" stroke="white" opacity=".78" />
        <path d="M-74 96L0 59 74 96 0 133Z" fill={paint('blue')} opacity=".92" />
        <ellipse cy="92" rx="50" ry="22" fill={paint('lit')} />
        <g transform="translate(0 41)">
          <path d="M-34 0L0 -17 34 0 0 17Z" fill={paint('core')} stroke="#248fff" strokeWidth=".9" />
          <path d="M-34 0L0 17V53L-34 36Z" fill={paint('blue')} stroke="#2c86ff" />
          <path d="M34 0L0 17V53L34 36Z" fill={paint('dark')} stroke="#1a55eb" />
          <path d="M-34 0L0 17 34 0M0 17V53" stroke="#befaff" strokeWidth="1.15" />
          <path d="M-16 0L0 -8 16 0 0 8Z" stroke="#fff" strokeWidth="1.2" fill="#efffff" fillOpacity=".3" />
          <path d="M-23 18l-6 2 6 8m13-3 5 8-5 2M-14 19l-5 14" stroke="#e4ffff" strokeWidth="2" />
        </g>
        <path d="M-74 70L0 107V133L-74 96Z" stroke="#2c7aff" fill={paint('blue')} fillOpacity=".73" />
        <path d="M74 70L0 107V133L74 96Z" stroke="#215bed" fill={paint('dark')} fillOpacity=".84" />
        <path d="M-74 70L0 107 74 70M0 107V133" stroke="#c6faff" strokeWidth="1.2" />
        <path
          d="M-74 70L-40 53 -34 56 -62 70 0 101 62 70 34 56 40 53 74 70 0 107Z"
          fill={paint('rim')}
          stroke="white"
          strokeWidth=".7"
        />
        <path d="M-74 96L0 133 74 96" stroke="#a8f9ff" strokeWidth="1.1" />
        <path d="M-52 42V24M51 49V30M13 14V7" stroke="#5a97f9" strokeDasharray="2 4" />
        {[
          [51, 28, 4],
          [-52, 22, 2.8],
          [13, 7, 2.3],
        ].map(([x, y, r]) => (
          <rect key={x} x={x - r} y={y - r} width={r * 2} height={r * 2} rx="1" fill="#68acff" />
        ))}
      </g>
    </svg>
  )
}
