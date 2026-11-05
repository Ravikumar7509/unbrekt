import React, { useEffect, useRef, useState, useCallback } from 'react';

interface DependencyGraphBgProps {
  className?: string;
  variant?: 'hero' | 'auth';
}

const L = [
  ['AGENTS', 'c', ['support-agent', 'billing-agent', 'research-agent', 'ops-agent']],
  ['TOOLS', 's', ['create_issue', 'search_docs', 'charge_card', 'send_email', 'run_query']],
  ['DEPENDENCIES', 'd', ['github-mcp', 'stripe-api', 'mailer-sdk', 'postgres-mcp']],
  ['MODELS', 't', ['llm-v4', 'embed-v2']]
] as const;

const F: [string, string][][] = [
  // Layer 0 -> 1 (Agents -> Tools)
  [
    ['support-agent', 'create_issue'],
    ['support-agent', 'search_docs'],
    ['billing-agent', 'charge_card'],
    ['research-agent', 'search_docs'],
    ['research-agent', 'run_query'],
    ['ops-agent', 'send_email'],
    ['ops-agent', 'run_query']
  ],
  // Layer 1 -> 2 (Tools -> Dependencies)
  [
    ['create_issue', 'github-mcp'],
    ['search_docs', 'github-mcp'],
    ['charge_card', 'stripe-api'],
    ['send_email', 'mailer-sdk'],
    ['run_query', 'postgres-mcp']
  ],
  // Layer 2 -> 3 (Dependencies -> Models)
  [
    ['github-mcp', 'llm-v4'],
    ['stripe-api', 'llm-v4'],
    ['mailer-sdk', 'embed-v2'],
    ['postgres-mcp', 'embed-v2']
  ]
];

const HOT: Record<string, boolean> = {
  'billing-agent': true,
  charge_card: true,
  'stripe-api': true
};

// Map children & parents for interactive graph traversal
const CH: Record<string, string[]> = {};
const PA: Record<string, string[]> = {};
F.forEach((layer) => {
  layer.forEach(([parent, child]) => {
    (CH[parent] = CH[parent] || []).push(child);
    (PA[child] = PA[child] || []).push(parent);
  });
});

function walk(node: string, map: Record<string, string[]>, visited: Set<string>) {
  (map[node] || []).forEach((next) => {
    if (!visited.has(next)) {
      visited.add(next);
      walk(next, map, visited);
    }
  });
}

function reach(n: string, from: number, to: number): string[] {
  let cur = [n];
  for (let l = from; l < to; l++) {
    const next: string[] = [];
    F[l].forEach(([a, b]) => {
      if (cur.includes(a) && !next.includes(b)) {
        next.push(b);
      }
    });
    cur = next;
  }
  return cur;
}

/** Complete animated SVG dependency graph with yellow/lime horizontal scanning beam. */
export const DependencyGraphBg: React.FC<DependencyGraphBgProps> = ({
  className = '',
  variant = 'hero'
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1200, height: 700 });
  const [activeSet, setActiveSet] = useState<Set<string> | null>(null);

  const updateSize = useCallback(() => {
    if (containerRef.current) {
      const { clientWidth, clientHeight } = containerRef.current;
      if (clientWidth > 0 && clientHeight > 0) {
        setSize({ width: clientWidth, height: clientHeight });
      }
    }
  }, []);

  useEffect(() => {
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [updateSize]);

  // Handle node hover / touch
  const handleNodeHover = (nodeName: string | null) => {
    if (!nodeName) {
      setActiveSet(null);
      return;
    }
    const set = new Set<string>([nodeName]);
    walk(nodeName, CH, set);
    walk(nodeName, PA, set);
    setActiveSet(set);
  };

  const { width: W, height: H } = size;

  // Responsive layout:
  // Never shift vertically! Keep horizontal desktop layout (Left: Agents & Tools, Right: Dependencies & Models)
  const isSingleColDesktop = W < 1260;
  const GAP = 28;
  const PW = 124;
  const PH = 28;

  type LayCol = { l: number; x: number; names: readonly string[] };
  const lay: LayCol[] = [];
  const pos: Record<string, { x: number; y: number }> = {};

  const top = variant === 'auth' ? 60 : 92;
  const rg = H - (variant === 'auth' ? 140 : 210);

  if (isSingleColDesktop) {
    // 1 column on left (AGENTS at x=18) and 1 column on right (DEPENDENCIES at x=W-18-PW)
    // Leaves maximum center space for headlines
    lay.push({ l: 0, x: 18, names: L[0][2] });
    lay.push({ l: 2, x: W - 18 - PW, names: L[2][2] });
  } else {
    // Full 4 columns on wide 1260px+ viewports
    lay.push({ l: 0, x: 20, names: L[0][2] });
    lay.push({ l: 1, x: 20 + (PW + GAP), names: L[1][2] });
    lay.push({ l: 2, x: W - 20 - PW - (PW + GAP), names: L[2][2] });
    lay.push({ l: 3, x: W - 20 - PW, names: L[3][2] });
  }

  lay.forEach((col) => {
    col.names.forEach((name, j) => {
      pos[name] = {
        x: col.x,
        y: top + ((j + 0.5) * rg) / col.names.length
      };
    });
  });

  // Generate Bezier Curves connecting adjacent layers
  function getPath(a: { x: number; y: number }, b: { x: number; y: number }) {
    const xa = a.x + PW;
    const xb = b.x;
    const m = (xa + xb) / 2;
    return `M${xa} ${a.y}C${m} ${a.y} ${m} ${b.y} ${xb} ${b.y}`;
  }

  type Edge = { aName: string; bName: string; isHot: boolean; d: string; key: string };
  const edges: Edge[] = [];

  for (let i = 0; i < lay.length - 1; i++) {
    const A = lay[i];
    const B = lay[i + 1];
    A.names.forEach((a) => {
      reach(a, A.l, B.l).forEach((b) => {
        if (pos[a] && pos[b]) {
          const isHot = !!(HOT[a] && HOT[b]);
          edges.push({
            aName: a,
            bName: b,
            isHot,
            d: getPath(pos[a], pos[b]),
            key: `${a}->${b}`
          });
        }
      });
    });
  }

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 pointer-events-auto overflow-hidden select-none cursor-default opacity-40 ${className}`}
    >
      <svg
        className="w-full h-full block"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
      >
        <defs>
          {/* Yellow/Lime Scanning Gradient Beam */}
          <linearGradient id="scanBeamGrad" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#C8F031" stopOpacity="0" />
            <stop offset="50%" stopColor="#C8F031" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#C8F031" stopOpacity="0.55" />
          </linearGradient>
        </defs>

        {/* 1. HORIZONTAL YELLOW/LIME SCANNING BEAM & SWEEP LINE */}
        <g opacity={0.4}>
          {/* Sweeping Lime Gradient Zone */}
          <rect x="-240" y="0" width="240" height={H} fill="url(#scanBeamGrad)">
            <animate
              attributeName="x"
              from="-240"
              to={W + 10}
              dur="8.5s"
              repeatCount="indefinite"
            />
          </rect>

          {/* Leading Yellow/Lime Vertical Beam Line */}
          <rect x="-2" y="0" width="2.5" height={H} fill="#C8F031" fillOpacity="0.85">
            <animate
              attributeName="x"
              from="-2"
              to={W + 248}
              dur="8.5s"
              repeatCount="indefinite"
            />
          </rect>
        </g>

        {/* 2. LAYER LABELS (Desktop) */}
        {lay.map((col, idx) => (
          <text
            key={idx}
            x={col.x}
            y={variant === 'auth' ? 36 : 52}
            className="font-mono font-semibold"
            fill="#77746A"
            fontSize="10"
            letterSpacing="0.14em"
          >
            {L[col.l][0]} · 0{col.names.length}
          </text>
        ))}

        {/* 3. BEZIER CONNECTION EDGES */}
        <g>
          {edges.map((e) => {
            const isLit = activeSet && activeSet.has(e.aName) && activeSet.has(e.bName);
            const isDimmed = activeSet && !isLit;

            let strokeColor = '#77746A';
            let strokeWidth = 1;
            let strokeOpacity = 0.45;

            // Only on hover show red line, and with exactly 0.5 opacity
            if (isLit) {
              strokeColor = '#D8341B';
              strokeWidth = 1.6;
              strokeOpacity = 0.5;
            } else if (isDimmed) {
              strokeOpacity = 0.15;
            }

            return (
              <path
                key={e.key}
                d={e.d}
                fill="none"
                stroke={strokeColor}
                strokeWidth={strokeWidth}
                strokeOpacity={strokeOpacity}
                className="transition-all duration-200"
              />
            );
          })}
        </g>

        {/* 4. PILL NODES */}
        <g>
          {lay.map((col) =>
            col.names.map((name) => {
              const p = pos[name];
              if (!p) return null;

              const isLit = activeSet ? activeSet.has(name) : false;
              const isDimmed = activeSet && !isLit;
              const isHighlighted = isLit; // Only on hover!

              const strokeColor = isHighlighted ? '#D8341B' : '#C9C4B4';
              const strokeOpacity = isHighlighted ? 0.6 : 1;
              const fillColor = isHighlighted ? '#FDE7E2' : '#FFFFFF';
              const fillOpacity = isHighlighted ? 0.85 : 0.95;
              const textColor = isHighlighted ? '#D8341B' : '#3A3832';
              const iconColor = isHighlighted ? '#D8341B' : '#5A564C';

              const iconX = p.x + 13;
              const iconType = L[col.l][1];
              const label = name;

              return (
                <g
                  key={name}
                  onMouseEnter={() => handleNodeHover(name)}
                  onMouseLeave={() => handleNodeHover(null)}
                  onTouchStart={() => handleNodeHover(name)}
                  className="cursor-default transition-opacity duration-200"
                  opacity={isDimmed ? 0.35 : 1}
                >
                  {/* Pulsing Ripple on stripe-api only when hovered */}
                  {name === 'stripe-api' && isHighlighted && (
                    <rect
                      x={p.x}
                      y={p.y - PH / 2}
                      width={PW}
                      height={PH}
                      rx="8"
                      fill="none"
                      stroke="#D8341B"
                      strokeOpacity="0.4"
                      strokeWidth="1.2"
                      className="animate-ping"
                      style={{ transformOrigin: `${p.x + PW / 2}px ${p.y}px` }}
                    />
                  )}

                  {/* Node Capsule Background */}
                  <rect
                    x={p.x}
                    y={p.y - PH / 2}
                    width={PW}
                    height={PH}
                    rx="8"
                    fill={fillColor}
                    fillOpacity={fillOpacity}
                    stroke={strokeColor}
                    strokeOpacity={strokeOpacity}
                    strokeWidth={isHighlighted ? 1.4 : 1}
                    className="transition-colors duration-200"
                  />

                  {/* Icon Indicator */}
                  {iconType === 'c' ? (
                    <circle
                      cx={iconX}
                      cy={p.y}
                      r="3.2"
                      fill="none"
                      stroke={iconColor}
                      strokeWidth="1.5"
                    />
                  ) : iconType === 's' ? (
                    <rect
                      x={iconX - 3}
                      y={p.y - 3}
                      width="6"
                      height="6"
                      fill={iconColor}
                    />
                  ) : iconType === 'd' ? (
                    <polygon
                      points={`${iconX},${p.y - 4.5} ${iconX + 4.5},${p.y} ${iconX},${p.y + 4.5} ${iconX - 4.5},${p.y}`}
                      fill={iconColor}
                    />
                  ) : (
                    <polygon
                      points={`${iconX},${p.y - 4} ${iconX + 4},${p.y + 3} ${iconX - 4},${p.y + 3}`}
                      fill={iconColor}
                    />
                  )}

                  {/* Node Label */}
                  <text
                    x={p.x + 25}
                    y={p.y + 3.8}
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="10.5"
                    fontWeight="500"
                    fill={textColor}
                    className="transition-colors duration-200"
                  >
                    {label}
                  </text>

                  {/* Red Alert Pill on stripe-api only when hovered */}
                  {name === 'stripe-api' && isHighlighted && (
                    <g opacity={0.4}>
                      <rect
                        x={p.x}
                        y={p.y + PH / 2 + 8}
                        width={114}
                        height={20}
                        rx="5"
                        fill="#D8341B"
                      />
                      <text
                        x={p.x + 8}
                        y={p.y + PH / 2 + 22}
                        fontFamily="JetBrains Mono, monospace"
                        fontSize="10"
                        fontWeight="600"
                        fill="#FFFFFF"
                      >
                        schema changed
                      </text>
                    </g>
                  )}
                </g>
              );
            })
          )}
        </g>
      </svg>
    </div>
  );
};
