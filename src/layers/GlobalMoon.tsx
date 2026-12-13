import { litOutline } from '../world/moon'
import { useMoon } from '../ui/useMoon'

function buildMoonLitPath(phase: number) {
  // The disc is drawn at the centre of a 200 x 200 box, radius 96.
  const points = litOutline(phase).map(([x, y]) => [100 + x * 96, 100 + y * 96])
  return `M ${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)} ` +
    points.slice(1).map(([x, y]) => `L ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') +
    ' Z'
}

export function GlobalMoon({ visible, halo = false }: { visible: boolean; halo?: boolean }) {
  // The real moon for tonight's date, the right way up for this hemisphere.
  const moon = useMoon()
  const litPath = buildMoonLitPath(moon.phase)

  const opacity = visible ? 0.94 : 0

  return (
    <div
      className={`global-moon ${halo && visible ? 'moon-halo' : ''}`}
      style={{ opacity }}
      aria-hidden={!visible}
      aria-label={visible ? `Moon, ${moon.name}, ${Math.round(moon.illumination * 100)} percent illuminated` : undefined}
      data-moon-phase={moon.phase.toFixed(3)}
    >
      <svg
        className={`global-moon-svg ${moon.southern ? 'southern' : ''}`}
        viewBox="0 0 200 200"
        role="img"
        aria-hidden="true"
      >
        <defs>
          <clipPath id="moon-disc-clip">
            <circle cx="100" cy="100" r="96" />
          </clipPath>
          <clipPath id="moon-lit-clip">
            <path d={litPath} />
          </clipPath>
        </defs>

        {/* The physical lunar disc occludes the star field even on the unlit side.
            Without this matte, stars behind the SVG read as if they are painted
            on top of the moon during crescent / quarter phases. */}
        <circle cx="100" cy="100" r="96" fill="rgba(0, 0, 0, 0.992)" />

        {/* Faint earthshine keeps the lunar body readable without faking the phase. */}
        <g clipPath="url(#moon-disc-clip)" opacity="0.075">
          <image href="/moon-texture.png" x="4" y="4" width="192" height="192" preserveAspectRatio="xMidYMid slice" />
          <image href="/moon-realistic.webp" x="4" y="4" width="192" height="192" preserveAspectRatio="xMidYMid slice" />
        </g>

        {/* The real illuminated portion: curved crescent / quarter / gibbous geometry. */}
        <g clipPath="url(#moon-lit-clip)">
          <image href="/moon-texture.png" x="4" y="4" width="192" height="192" preserveAspectRatio="xMidYMid slice" />
          <image href="/moon-realistic.webp" x="4" y="4" width="192" height="192" preserveAspectRatio="xMidYMid slice" />
        </g>

        <circle cx="100" cy="100" r="96" fill="none" stroke="rgba(220,228,234,0.08)" strokeWidth="0.8" />
      </svg>
    </div>
  )
}

