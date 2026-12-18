"use client";

import { useEffect, useRef } from "react";

// Animated "network" behind the home hero: drifting nodes joined by lines,
// with data pulses running along some of the links and a gentle pull
// toward the mouse. Canvas only, no data. Pauses when the tab is hidden;
// with reduced motion it draws one still frame.
export function TechBackground({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const LINK = 150;
    let w = 0;
    let h = 0;
    let raf = 0;
    const mouse = { x: -9999, y: -9999 };

    type Node = { x: number; y: number; vx: number; vy: number; r: number; green: boolean };
    type Pulse = { a: number; b: number; t: number; speed: number };
    let nodes: Node[] = [];
    let pulses: Pulse[] = [];

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas!.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(110, Math.max(36, (w * h) / 14000)));
      nodes = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: Math.random() * 1.6 + 1,
        green: i % 5 === 0,
      }));
      pulses = [];
    }

    function frame() {
      ctx!.clearRect(0, 0, w, h);

      for (const n of nodes) {
        if (!reduce) {
          const dx = mouse.x - n.x;
          const dy = mouse.y - n.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 220 * 220) {
            n.vx += dx * 0.000012;
            n.vy += dy * 0.000012;
          }
          n.vx = Math.max(-0.6, Math.min(0.6, n.vx));
          n.vy = Math.max(-0.6, Math.min(0.6, n.vy));
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < -20) n.x = w + 20;
          if (n.x > w + 20) n.x = -20;
          if (n.y < -20) n.y = h + 20;
          if (n.y > h + 20) n.y = -20;
        }
      }

      // links
      const links: [number, number][] = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < LINK) {
            links.push([i, j]);
            const near = Math.hypot((a.x + b.x) / 2 - mouse.x, (a.y + b.y) / 2 - mouse.y) < 180;
            ctx!.strokeStyle = near
              ? `rgba(47,168,102,${0.45 * (1 - d / LINK)})`
              : `rgba(32,71,136,${0.22 * (1 - d / LINK)})`;
            ctx!.lineWidth = near ? 1.2 : 0.8;
            ctx!.beginPath();
            ctx!.moveTo(a.x, a.y);
            ctx!.lineTo(b.x, b.y);
            ctx!.stroke();
          }
        }
      }

      // nodes
      for (const n of nodes) {
        ctx!.beginPath();
        ctx!.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx!.fillStyle = n.green ? "rgba(47,168,102,0.85)" : "rgba(32,71,136,0.55)";
        ctx!.fill();
      }

      // data pulses travelling along links
      if (!reduce) {
        if (links.length && pulses.length < 14 && Math.random() < 0.08) {
          const [a, b] = links[Math.floor(Math.random() * links.length)];
          pulses.push({ a, b, t: 0, speed: 0.012 + Math.random() * 0.018 });
        }
        pulses = pulses.filter((p) => p.t <= 1);
        for (const p of pulses) {
          p.t += p.speed;
          const a = nodes[p.a];
          const b = nodes[p.b];
          if (!a || !b) continue;
          const x = a.x + (b.x - a.x) * p.t;
          const y = a.y + (b.y - a.y) * p.t;
          const g = ctx!.createRadialGradient(x, y, 0, x, y, 7);
          g.addColorStop(0, "rgba(115,232,156,0.95)");
          g.addColorStop(1, "rgba(115,232,156,0)");
          ctx!.fillStyle = g;
          ctx!.beginPath();
          ctx!.arc(x, y, 7, 0, Math.PI * 2);
          ctx!.fill();
        }
      }

      if (!reduce && !document.hidden) raf = requestAnimationFrame(frame);
    }

    const onMove = (e: PointerEvent) => {
      const rect = canvas!.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };
    const onLeave = () => {
      mouse.x = -9999;
      mouse.y = -9999;
    };
    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    const onResize = () => {
      resize();
      if (reduce) frame();
    };

    resize();
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className={`pointer-events-none absolute inset-0 size-full ${className}`} />;
}
