"use client";

import { useEffect, useRef } from "react";

// Custom cursor for the public FECT site: a big ring that glides after the
// mouse and a small dot that sits exactly on it. Over links/buttons the ring
// grows with a soft green glow; pressing squeezes it. Brand blue on light
// sections, white over anything marked data-cursor-dark. Only for real mice
// (pointer: fine); touch devices keep the normal behaviour.
export function SiteCursor() {
  const ring = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const r = ring.current;
    const d = dot.current;
    if (!r || !d) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.classList.add("site-cursor-on");

    let x = -100, y = -100, rx = -100, ry = -100;
    let raf = 0;
    let visible = false;

    const loop = () => {
      const k = reduce ? 1 : 0.18;
      rx += (x - rx) * k;
      ry += (y - ry) * k;
      r.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX;
      y = e.clientY;
      d.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      if (!visible) {
        visible = true;
        rx = x;
        ry = y;
        r.dataset.show = d.dataset.show = "1";
      }
      const t = e.target as Element | null;
      const hot = !!t?.closest("a, button, [role='button'], summary, label, select");
      const text = !hot && !!t?.closest("input, textarea, [contenteditable='true']");
      r.dataset.hot = hot ? "1" : "";
      r.dataset.dark = t?.closest("[data-cursor-dark]") ? "1" : "";
      r.dataset.text = d.dataset.text = text ? "1" : "";
    };
    const onLeave = () => {
      visible = false;
      r.dataset.show = d.dataset.show = "";
    };
    const onDown = () => (r.dataset.down = "1");
    const onUp = () => (r.dataset.down = "");

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    return () => {
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove("site-cursor-on");
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <>
      <div ref={ring} aria-hidden className="site-cursor-ring" />
      <div ref={dot} aria-hidden className="site-cursor-dot" />
    </>
  );
}
