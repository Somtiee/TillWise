"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { useMedia } from "@/components/ui/media";

/** True once the element has been seen (or, with `live`, while it is on screen). */
export function useSeen<T extends Element>(live = false, threshold = 0.35): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry!.isIntersecting) {
        setSeen(true);
        if (!live) observer.disconnect();
      } else if (live) setSeen(false);
    }, { threshold });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [live, threshold]);
  return [ref, seen];
}

/** Steps through a short looping scene while it is on screen. With reduced motion it holds the last beat. */
export function useScene(beats: number, wait: (beat: number) => number) {
  const [ref, visible] = useSeen<HTMLDivElement>(true, 0.15);
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const [beat, setBeat] = useState(0);
  const [paused, setPaused] = useState(false);
  const playing = visible && !paused && !still;
  const delay = wait(beat);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setBeat((beat + 1) % beats), delay);
    return () => clearTimeout(timer);
  }, [playing, beat, beats, delay]);
  return {
    ref,
    beat: still && !paused ? beats - 1 : beat,
    paused: paused || still,
    toggle: () => setPaused(!paused),
    still,
    go(next: number) {
      setPaused(true);
      setBeat(next);
    },
  };
}
