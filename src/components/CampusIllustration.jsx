import { useRef } from 'react'

const SPARKLES = [
  { top: '12%', left: '18%', delay: '0s', size: 6, color: '#fde047' },
  { top: '20%', left: '84%', delay: '1.1s', size: 5, color: '#c084fc' },
  { top: '70%', left: '12%', delay: '0.6s', size: 4, color: '#38bdf8' },
  { top: '76%', left: '88%', delay: '1.7s', size: 6, color: '#fbbf24' },
  { top: '42%', left: '6%', delay: '2.2s', size: 5, color: '#a855f7' },
  { top: '38%', left: '94%', delay: '0.4s', size: 4, color: '#2dd4bf' },
]

export default function CampusIllustration() {
  const stageRef = useRef(null)

  function handleMove(event) {
    const el = stageRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const px = (event.clientX - rect.left) / rect.width - 0.5
    const py = (event.clientY - rect.top) / rect.height - 0.5
    el.style.setProperty('--stage-ry', `${(px * 26).toFixed(2)}deg`)
    el.style.setProperty('--stage-rx', `${(-py * 22).toFixed(2)}deg`)
    el.style.setProperty('--stage-tx', `${(px * 14).toFixed(1)}px`)
    el.style.setProperty('--stage-ty', `${(py * 12).toFixed(1)}px`)
  }

  function handleLeave() {
    const el = stageRef.current
    if (!el) return
    el.style.setProperty('--stage-ry', '0deg')
    el.style.setProperty('--stage-rx', '0deg')
    el.style.setProperty('--stage-tx', '0px')
    el.style.setProperty('--stage-ty', '0px')
  }

  return (
    <div
      className="campus-3d-scene"
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      <div className="campus-3d-stage" ref={stageRef}>
        {/* Deep volumetric halo */}
        <div className="campus-3d-halo" aria-hidden="true" />

        {/* Dual 3D orbiting holographic rings */}
        <div className="campus-3d-ring campus-3d-ring--outer" aria-hidden="true">
          <span className="campus-3d-orb campus-3d-orb--gold" />
          <span className="campus-3d-orb campus-3d-orb--cyan" />
        </div>
        <div className="campus-3d-ring campus-3d-ring--inner" aria-hidden="true">
          <span className="campus-3d-orb campus-3d-orb--purple" />
        </div>

        {/* Glowing 3D floor pedestal */}
        <div className="campus-3d-pedestal" aria-hidden="true" />

        {/* Floating 3D sparkles */}
        {SPARKLES.map((s, i) => (
          <span
            key={i}
            className="campus-3d-sparkle"
            aria-hidden="true"
            style={{
              top: s.top,
              left: s.left,
              width: `${s.size}px`,
              height: `${s.size}px`,
              background: s.color,
              boxShadow: `0 0 12px ${s.color}`,
              animationDelay: s.delay,
            }}
          />
        ))}

        {/* Floating 3D glassmorphic campus chips */}
        <div className="campus-3d-chip campus-3d-chip--tl" aria-hidden="true">
          <span className="chip-dot chip-dot--gold" />
          DU Experts
        </div>
        <div className="campus-3d-chip campus-3d-chip--tr" aria-hidden="true">
          <span className="chip-dot chip-dot--cyan" />
          Jobs &amp; Internships
        </div>
        <div className="campus-3d-chip campus-3d-chip--bl" aria-hidden="true">
          <span className="chip-dot chip-dot--purple" />
          Academics
        </div>
        <div className="campus-3d-chip campus-3d-chip--br" aria-hidden="true">
          <span className="chip-dot chip-dot--emerald" />
          Higher Studies
        </div>

        {/* Main elevated 3D graduation cap & books */}
        <div className="campus-3d-hero">
          <svg
            className="campus-art"
            viewBox="64 24 312 294"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <ellipse
              className="ground-shadow"
              cx="220"
              cy="292"
              fill="#0b0217"
              opacity="0.9"
              rx="155"
              ry="16"
            />

            <g className="book-layer book-layer--1">
              <path
                d="M96 277 L340 277 C345 277 348 280 348 284 L344 295 L96 295 C90 295 88 290 88 286 Z"
                fill="#fffbeb"
                stroke="#1f0a3d"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <line stroke="#fde68a" strokeLinecap="round" strokeWidth="2" x1="108" x2="336" y1="283" y2="283" />
              <line stroke="#fde68a" strokeLinecap="round" strokeWidth="2" x1="106" x2="334" y1="289" y2="289" />
              <path
                d="M82 271 C82 265 88 261 96 261 L348 261 C354 261 358 266 358 272 L354 286 C354 292 348 297 340 297 L94 297 C86 297 82 291 82 284 Z"
                fill="#4338ca"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <line stroke="#818cf8" strokeLinecap="round" strokeWidth="3.5" x1="88" x2="88" y1="267" y2="291" />
              <line stroke="#c7d2fe" strokeLinecap="round" strokeWidth="2" x1="97" x2="97" y1="265" y2="293" />
              <rect fill="#ffffff" height="6" opacity="0.75" rx="3" width="55" x="135" y="276" />
            </g>

            <g className="book-layer book-layer--2">
              <path
                d="M112 249 L326 249 C330 249 334 252 334 256 L330 266 L112 266 C108 266 104 262 104 258 Z"
                fill="#fdf4ff"
                stroke="#1f0a3d"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <line stroke="#f5d0fe" strokeLinecap="round" strokeWidth="2" x1="120" x2="322" y1="255" y2="255" />
              <line stroke="#f5d0fe" strokeLinecap="round" strokeWidth="2" x1="118" x2="320" y1="261" y2="261" />
              <path
                d="M100 243 C100 238 105 234 112 234 L332 234 C338 234 342 238 342 244 L338 258 C338 263 334 267 328 267 L110 267 C104 267 100 262 100 256 Z"
                fill="#0f766e"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <line stroke="#2dd4bf" strokeLinecap="round" strokeWidth="3" x1="108" x2="108" y1="239" y2="262" />
              <rect fill="#ffffff" height="6" rx="3" stroke="#140628" strokeWidth="1.8" width="50" x="124" y="247" />
            </g>

            <g className="book-layer book-layer--3">
              <path
                d="M128 221 L310 221 C314 221 318 224 318 228 L314 238 L126 238 C122 238 118 234 118 230 Z"
                fill="#fffbeb"
                stroke="#1f0a3d"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <line stroke="#fde68a" strokeLinecap="round" strokeWidth="2" x1="134" x2="306" y1="228" y2="228" />
              <path
                d="M116 215 C116 210 121 206 128 206 L318 206 C324 206 328 210 328 216 L324 230 C324 235 320 239 314 239 L126 239 C120 239 116 235 116 229 Z"
                fill="#6b21a8"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <line stroke="#c084fc" strokeLinecap="round" strokeWidth="3" x1="124" x2="124" y1="211" y2="234" />
              <path
                d="M236 219 Q244 238 238 256 L247 251 L256 256 Q252 238 244 219 Z"
                fill="#fcd34d"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="2.5"
              />
            </g>

            <g className="scholar">
              <path
                d="M152 118 L170 200 C170 210 270 210 270 200 L288 118 Z"
                fill="#4c1d95"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <path d="M174 122 L185 198" stroke="#7e22ce" strokeLinecap="round" strokeWidth="3" />
              <path d="M220 120 L220 202" stroke="#9333ea" strokeLinecap="round" strokeWidth="2.5" />
              <path
                d="M170 200 C178 209 262 209 270 200"
                fill="none"
                stroke="#fcd34d"
                strokeLinecap="round"
                strokeWidth="4.5"
              />
              <polygon
                fill="#240747"
                points="76,96 220,158 220,172 76,110"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <polygon
                fill="#3b0764"
                points="364,96 220,158 220,172 364,110"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />
              <polygon
                fill="#581c87"
                points="76,96 220,34 364,96 220,158"
                stroke="#140628"
                strokeLinejoin="round"
                strokeWidth="3.8"
              />
              <polygon fill="#6b21a8" opacity="0.9" points="76,96 220,34 220,158" />
              <polygon fill="#4c1d95" points="220,34 364,96 220,158" />
              <polygon
                fill="none"
                opacity="0.8"
                points="94,96 220,46 346,96 220,146"
                stroke="#a855f7"
                strokeLinejoin="round"
                strokeWidth="2.5"
              />
              <circle cx="220" cy="96" fill="#140628" r="11" />
              <circle cx="220" cy="96" fill="#fcd34d" r="9.5" stroke="#140628" strokeWidth="2.5" />
              <circle cx="218" cy="93" fill="#ffffff" r="3" />
              <g className="tassel">
                <path d="M220 96 Q248 100 274 118" fill="none" stroke="#fde047" strokeLinecap="round" strokeWidth="4.5" />
                <path d="M220 96 Q248 100 274 118" fill="none" stroke="#140628" strokeLinecap="round" strokeWidth="1.5" />
                <path d="M274 118 Q283 140 286 162" fill="none" stroke="#fcd34d" strokeLinecap="round" strokeWidth="4" />
                <path d="M274 118 Q283 140 286 162" fill="none" stroke="#140628" strokeLinecap="round" strokeWidth="1.5" />
                <circle cx="286" cy="164" fill="#fcd34d" r="6" stroke="#140628" strokeWidth="2.8" />
                <circle cx="284" cy="162" fill="#ffffff" r="1.8" />
                <rect fill="#d97706" height="6" rx="2" stroke="#140628" strokeWidth="2.4" width="10" x="281" y="167" />
                <path
                  d="M278 173 L274 228 C274 233 298 233 298 228 L294 173 Z"
                  fill="#fcd34d"
                  stroke="#140628"
                  strokeLinejoin="round"
                  strokeWidth="3"
                />
                <line stroke="#fef08a" strokeLinecap="round" strokeWidth="2" x1="281" x2="279" y1="176" y2="225" />
                <line stroke="#ffffff" strokeLinecap="round" strokeWidth="2.2" x1="286" x2="286" y1="176" y2="227" />
                <line stroke="#d97706" strokeLinecap="round" strokeWidth="2" x1="291" x2="293" y1="176" y2="225" />
              </g>
            </g>
          </svg>
        </div>
      </div>
    </div>
  )
}
