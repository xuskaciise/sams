"use client";

import { useEffect, useRef } from "react";

// App-wide custom cursor (mounted once in app/layout.tsx, so it covers SAMS
// and the public FECT site): a large SIU-blue ring that glides after the
// mouse with a blue dot on the exact point. Over links/buttons the ring grows
// and fills with a soft blue glow; pressing squeezes it; over text fields and
// the code editor it gets out of the way (native text cursor). On dark
// backgrounds it switches to a light blue so it stays visible. Only for real
// mice (pointer: fine); touch devices are untouched.

const HOT = "a, button, [role='button'], [role='menuitem'], [role='option'], [role='tab'], summary, label, select, [data-slot='select-trigger']";
const TEXT = "input:not([type='checkbox']):not([type='radio']):not([type='range']), textarea, [contenteditable='true'], .monaco-editor";

function isDarkBackground(el: Element | null): boolean {
  if (!el) return false;
  if (el.closest("[data-cursor-dark]")) return true;
  if (el.closest("[data-cursor-light]")) return false;
  let node: Element | null = el;
  while (node && node !== document.documentElement) {
    const bg = getComputedStyle(node).backgroundColor;
    const m = bg.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const [r, g, b, a = "1"] = m[1].split(",").map((v) => v.trim());
      if (parseFloat(a) > 0.5) {
        const lum = (0.2126 * +r + 0.7152 * +g + 0.0722 * +b) / 255;
        return lum < 0.45;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export function BrandCursor() {
  const ring = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const r = ring.current;
    const d = dot.current;
    if (!r || !d) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.classList.add("brand-cursor-on");

    let x = -200, y = -200, rx = -200, ry = -200;
    let raf = 0;
    let visible = false;
    let lastTarget: Element | null = null;

    const loop = () => {
      const k = reduce ? 1 : 0.2;
      rx += (x - rx) * k;
      ry += (y - ry) * k;
      r.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const show = (on: boolean) => {
      visible = on;
      r.dataset.show = d.dataset.show = on ? "1" : "";
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX;
      y = e.clientY;
      d.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      if (!visible) {
        rx = x;
        ry = y;
        show(true);
      }
      const t = e.target as Element | null;
      if (t === lastTarget) return;
      lastTarget = t;
      const text = !!t?.closest(TEXT);
      const hot = !text && !!t?.closest(HOT);
      r.dataset.text = d.dataset.text = text ? "1" : "";
      r.dataset.hot = hot ? "1" : "";
      r.dataset.dark = d.dataset.dark = isDarkBackground(t) ? "1" : "";
    };
    // Leaving the window, or moving into an iframe (live previews), hides it.
    const onOut = (e: MouseEvent) => {
      if (!e.relatedTarget) show(false);
    };
    const onDown = () => (r.dataset.down = "1");
    const onUp = () => (r.dataset.down = "");

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("mouseout", onOut);
    const onBlur = () => show(false);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    return () => {
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove("brand-cursor-on");
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("mouseout", onOut);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <>
      <div ref={ring} aria-hidden className="brand-cursor-ring" />
      <div ref={dot} aria-hidden className="brand-cursor-dot" />
    </>
  );
}
