"use client";

import { useEffect, useRef, useState } from "react";

type NetworkInfo = { saveData?: boolean; effectiveType?: string };

/** The home hero's globe: a still that paints at once, and a looping video of the same scene
 * that fades in over it once the page is idle. Phones get a smaller video; Data Saver, slow
 * connections and reduced motion get the still only. Also tells the header when it has
 * scrolled past the hero, so the header can go back to its light look. */
export default function HeroGlobe() {
  const plate = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);

  // Header state: dark while the hero is under it.
  useEffect(() => {
    const hero = plate.current?.closest(".hero");
    if (!hero) return undefined;
    const root = document.documentElement;
    const io = new IntersectionObserver(([entry]) => {
      root.dataset.pastHero = entry.isIntersecting ? "false" : "true";
    }, { rootMargin: "-64px 0px 0px 0px" });
    io.observe(hero);
    return () => {
      io.disconnect();
      delete root.dataset.pastHero;
    };
  }, []);

  // Pick the video once the page has loaded and gone idle, so it never competes with the page itself.
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const net = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    if (motion.matches || net?.saveData || /(^|-)2g$/.test(net?.effectiveType ?? "")) return undefined;
    const choose = () => setSrc(window.matchMedia("(max-width: 48rem)").matches
      ? "/hero/globe-854.mp4" : "/hero/globe-1280.mp4");
    let idle = 0;
    let timer = 0;
    const schedule = () => {
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(choose, { timeout: 2500 });
      else timer = window.setTimeout(choose, 600);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    const stop = () => { if (motion.matches) { setSrc(null); setPlaying(false); } };
    motion.addEventListener("change", stop);
    return () => {
      window.removeEventListener("load", schedule);
      motion.removeEventListener("change", stop);
      if (idle) window.cancelIdleCallback(idle);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  // Play only while the hero is on screen.
  useEffect(() => {
    const v = video.current;
    if (!src || !v) return undefined;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) v.play().catch(() => {});
      else v.pause();
    });
    io.observe(v);
    return () => io.disconnect();
  }, [src]);

  return (
    <div className="hero-plate" ref={plate} aria-hidden="true">
      <div className="hero-scene">
        <img
          src="/hero/globe-1672.webp"
          srcSet="/hero/globe-828.webp 828w, /hero/globe-1672.webp 1672w"
          sizes="(max-width: 48rem) 210vw, 100vw"
          width={1672}
          height={941}
          alt=""
          fetchPriority="high"
          decoding="async"
        />
        {src && (
          <video
            ref={video}
            className={playing ? "is-playing" : undefined}
            src={src}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onPlaying={() => setPlaying(true)}
          />
        )}
      </div>
    </div>
  );
}
