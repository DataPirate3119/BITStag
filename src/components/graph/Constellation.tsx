"use client";

import Link from "next/link";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type SimulationNodeDatum,
} from "d3-force";
import { useEffect, useMemo, useRef, useState } from "react";
import { displayName, type ConstellationData } from "@/lib/graph";
import styles from "./graph.module.css";

type Mode = "branch" | "hostel";
type Node = SimulationNodeDatum & ConstellationData["nodes"][number];

// Eight hues that read on the dusk background, then "other".
const PALETTE = [
  "#e2774f",
  "#5cc2bd",
  "#ecd3ae",
  "#e0b84a",
  "#d98ca0",
  "#8fb8e8",
  "#9cc58a",
  "#b9a3e3",
];
const OTHER = "#8a786a";

function groupsFor(nodes: Node[], mode: Mode, labels: Record<string, string>) {
  const counts = new Map<string, number>();
  for (const n of nodes) {
    const key = mode === "branch" ? n.branch_code : n.hostel_id;
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, PALETTE.length);
  const colour = new Map(top.map(([k], i) => [k, PALETTE[i]]));
  const legend = top.map(([k], i) => ({
    key: k,
    label: labels[k] ?? k,
    colour: PALETTE[i],
  }));
  return { colour, legend };
}

export function Constellation({
  data,
  branchNames,
  hostelNames,
}: {
  data: ConstellationData;
  branchNames: Record<string, string>;
  hostelNames: Record<string, string>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<Node[]>([]);
  const viewRef = useRef({ scale: 1, x: 0, y: 0 });
  const drawRef = useRef<() => void>(() => {});
  const [mode, setMode] = useState<Mode>("branch");
  const [picked, setPicked] = useState<Node | null>(null);

  const nodes = useMemo<Node[]>(
    () => data.nodes.map((n) => ({ ...n })),
    [data],
  );
  const { colour, legend } = useMemo(
    () => groupsFor(nodes, mode, mode === "branch" ? branchNames : hostelNames),
    [nodes, mode, branchNames, hostelNames],
  );

  // Drawing reads the latest colours and selection through refs, so changing
  // them redraws without restarting the layout.
  const paintRef = useRef({ mode, colour, picked });
  useEffect(() => {
    paintRef.current = { mode, colour, picked };
    drawRef.current();
  }, [mode, colour, picked]);

  // Layout and drawing. The simulation runs once per data set.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    nodesRef.current = nodes;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const links = data.edges
      .filter(([a, b]) => byId.has(a) && byId.has(b))
      .map(([a, b]) => ({ source: byId.get(a)!, target: byId.get(b)! }));

    const me = nodes.find((n) => n.depth === 0);
    if (me) {
      me.fx = 0;
      me.fy = 0;
    }

    const radius = (n: Node) => (n.depth === 0 ? 9 : n.depth === 1 ? 6 : 3.5);

    function draw() {
      const c = canvasRef.current;
      if (!c || !ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      // Fit everything in view.
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of nodes) {
        minX = Math.min(minX, n.x ?? 0);
        maxX = Math.max(maxX, n.x ?? 0);
        minY = Math.min(minY, n.y ?? 0);
        maxY = Math.max(maxY, n.y ?? 0);
      }
      const pad = 28;
      const scale = Math.min(
        2.2,
        (w - pad * 2) / Math.max(1, maxX - minX),
        (h - pad * 2) / Math.max(1, maxY - minY),
      );
      const x = w / 2 - ((minX + maxX) / 2) * scale;
      const y = h / 2 - ((minY + maxY) / 2) * scale;
      viewRef.current = { scale, x, y };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      for (const l of links) {
        const s = l.source;
        const t = l.target;
        ctx.strokeStyle =
          s.depth === 0 || t.depth === 0
            ? "rgba(236, 211, 174, 0.45)"
            : "rgba(236, 211, 174, 0.16)";
        ctx.beginPath();
        ctx.moveTo(x + (s.x ?? 0) * scale, y + (s.y ?? 0) * scale);
        ctx.lineTo(x + (t.x ?? 0) * scale, y + (t.y ?? 0) * scale);
        ctx.stroke();
      }
      const { mode: m, colour: col, picked: sel } = paintRef.current;
      for (const n of nodes) {
        const key = m === "branch" ? n.branch_code : n.hostel_id;
        ctx.fillStyle =
          n.depth === 0 ? "#f5e9db" : (key && col.get(key)) || OTHER;
        ctx.beginPath();
        ctx.arc(
          x + (n.x ?? 0) * scale,
          y + (n.y ?? 0) * scale,
          radius(n),
          0,
          Math.PI * 2,
        );
        ctx.fill();
        if (sel?.id === n.id) {
          ctx.strokeStyle = "#f5e9db";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
    }
    drawRef.current = draw;

    const sim = forceSimulation<Node>(nodes)
      .force(
        "link",
        forceLink<Node, { source: Node; target: Node }>(links).distance((l) =>
          l.source.depth === 0 || l.target.depth === 0 ? 70 : 34,
        ),
      )
      .force("charge", forceManyBody<Node>().strength(-38))
      .force(
        "collide",
        forceCollide<Node>((n) => radius(n) + 2),
      )
      .force("center", forceCenter(0, 0))
      .stop();

    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let frame = 0;
    if (reduce) {
      sim.tick(300);
      draw();
    } else {
      // A short settle-in animation, then it stays still.
      let ticks = 0;
      const step = () => {
        sim.tick();
        draw();
        ticks += 1;
        if (ticks < 240 && sim.alpha() > sim.alphaMin())
          frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    const onResize = () => draw();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      sim.stop();
    };
  }, [nodes, data.edges]);

  function nodeAt(clientX: number, clientY: number) {
    const c = canvasRef.current;
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    const { scale, x, y } = viewRef.current;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    let best: Node | null = null;
    let bestD = 18 * 18;
    for (const n of nodesRef.current) {
      const dx = x + (n.x ?? 0) * scale - px;
      const dy = y + (n.y ?? 0) * scale - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  function saveImage() {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "bitstag-constellation.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  }

  const groupNames = mode === "branch" ? branchNames : hostelNames;

  return (
    <>
      <div
        className={styles.mapControls}
        role="group"
        aria-label="Colour people by"
      >
        <button
          type="button"
          className={`btn btn-small ${mode === "branch" ? "btn-primary" : "btn-quiet"}`}
          aria-pressed={mode === "branch"}
          onClick={() => setMode("branch")}
        >
          By branch
        </button>
        <button
          type="button"
          className={`btn btn-small ${mode === "hostel" ? "btn-primary" : "btn-quiet"}`}
          aria-pressed={mode === "hostel"}
          onClick={() => setMode("hostel")}
        >
          By bhawan
        </button>
        <button
          type="button"
          className="btn btn-small btn-quiet"
          onClick={saveImage}
        >
          Save as image
        </button>
      </div>
      <div className={styles.mapWrap}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Map of ${nodes.length} people: you, your links and their links`}
          onClick={(e) => setPicked(nodeAt(e.clientX, e.clientY))}
        />
        {picked && (
          <div className={styles.mapTip}>
            {picked.is_me ? (
              "You"
            ) : (
              <>
                {displayName(picked)}
                {picked.depth === 1 ? " (your link)" : ""}
                {(() => {
                  const key =
                    mode === "branch" ? picked.branch_code : picked.hostel_id;
                  return key ? `, ${groupNames[key] ?? key}` : "";
                })()}{" "}
                <Link href={`/u/${picked.id}`}>Open profile</Link>
              </>
            )}
          </div>
        )}
      </div>
      <ul className={styles.legend} aria-label="Colours">
        {legend.map((g) => (
          <li key={g.key}>
            <span
              className={styles.swatch}
              style={{ background: g.colour }}
              aria-hidden="true"
            />
            {g.label}
          </li>
        ))}
        <li>
          <span
            className={styles.swatch}
            style={{ background: OTHER }}
            aria-hidden="true"
          />
          Other or not shown
        </li>
      </ul>
      <details>
        <summary>People on this map ({nodes.length - 1})</summary>
        <ul>
          {nodes
            .filter((n) => n.depth > 0)
            .map((n) => (
              <li key={n.id}>
                <Link href={`/u/${n.id}`}>{displayName(n)}</Link>
                {n.depth === 1 ? " (your link)" : ""}
              </li>
            ))}
        </ul>
      </details>
    </>
  );
}
