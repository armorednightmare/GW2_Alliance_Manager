"use client";
import React, { useCallback, useRef } from "react";

/**
 * Drag-Auswahl für die SVG-Charts: Mouse-Down + Ziehen auf dem Plot markiert
 * einen horizontalen Bereich (Overlay-Rect); Loslassen ruft onZoom(t0, t1).
 * Ein Klick ohne Bewegung (< 5px) löst nichts aus (Hover bleibt unberührt).
 * Die Umrechnung Plot-x → Zeit erfolgt gegen die sichtbare Domain [minT, maxT].
 */
export function useChartDragZoom(
  enabled: boolean,
  minT: number,
  maxT: number,
  padLeft: number,
  padRight: number,
  width: number,
  onZoom: (t0: number, t1: number) => void
) {
  const dragRef = useRef<{ startClientX: number; startT: number; currentT: number } | null>(null);
  const [drag, setDrag] = React.useState<{ startT: number; currentT: number } | null>(null);
  if (!enabled) dragRef.current = null;

  const clientXToTime = useCallback(
    (clientX: number, svg: SVGSVGElement): number => {
      const rect = svg.getBoundingClientRect();
      const plotWidth = Math.max(1, rect.width - padLeft - padRight);
      const plotX = ((clientX - rect.left) / rect.width) * width;
      const frac = (plotX - padLeft) / Math.max(1, width - padLeft - padRight);
      const clamped = Math.min(1, Math.max(0, frac));
      return minT + clamped * (maxT - minT);
    },
    [minT, maxT, padLeft, padRight, width]
  );

  const dragHandlers = {
    onMouseMove: (e: React.MouseEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      if (!d) return;
      const t = clientXToTime(e.clientX, e.currentTarget);
      d.currentT = t;
      setDrag({ startT: d.startT, currentT: t });
    },
    onMouseUp: (e: React.MouseEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      const movedPx = Math.abs(e.clientX - d.startClientX);
      if (movedPx < 5) return;
      const t0 = Math.min(d.startT, d.currentT);
      const t1 = Math.max(d.startT, d.currentT);
      if (t1 > t0) onZoom(t0, t1);
    },
    onMouseDown: (e: React.MouseEvent<SVGSVGElement>) => {
      const t = clientXToTime(e.clientX, e.currentTarget);
      dragRef.current = { startClientX: e.clientX, startT: t, currentT: t };
      setDrag({ startT: t, currentT: t });
    },
    onMouseLeave: () => {
      dragRef.current = null;
      setDrag(null);
    },
  };

  return { drag, dragHandlers };
}
