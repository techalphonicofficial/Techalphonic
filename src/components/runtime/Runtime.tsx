"use client";

import { useEffect } from "react";
import { storage, track, useSite } from "./site-context";

/*
 * Page behaviour shared by every page (port of resources/js/app.js):
 *  - scroll reveals for [data-reveal] / [data-aos] / [data-split] (CSS animations in globals.css)
 *  - cursor spotlight on .spotlight cards and magnetic [data-magnetic] buttons
 *  - conversion tracking (phone, WhatsApp, CTA clicks) into dataLayer
 *  - [data-enquiry] / #enquiry-popup links open the popup, [data-video] opens the lightbox
 *  - automatic popup (timer / exit intent), first-touch UTM capture
 * Markup keeps the Blade data attributes, so templates were ported without behavioural changes.
 */
/**
 * Scroll reveals. Rendered as the last child of every page: its effect runs only after the whole page
 * subtree has hydrated, so adding classes/styles can never cause a hydration mismatch.
 */
export function RevealScope() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io =
      !reduce && "IntersectionObserver" in window
        ? new IntersectionObserver(
          (entries) =>
            entries.forEach((e) => {
              if (!e.isIntersecting) return;
              e.target.classList.add("is-in");
              io?.unobserve(e.target);
            }),
          { rootMargin: "0px 0px -4% 0px", threshold: 0.05 },
        )
        : null;

    // Tracked per effect run (not with a DOM marker) so a re-run after cleanup observes everything again.
    const seen = new WeakSet<Element>();
    const prepare = (initial = false) => {
      const vh = window.innerHeight || 800;
      const pending: HTMLElement[] = [];
      document.querySelectorAll<HTMLElement>("[data-reveal], [data-aos], [data-split]").forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (!el.classList.contains("is-in")) pending.push(el);
      });
      if (!pending.length) return;

      // Batch all DOM reads before any DOM writes to avoid forced synchronous reflows.
      const tops = initial ? pending.map((el) => el.getBoundingClientRect().top) : [];
      const delays = pending.map((el) => {
        let delay = el.dataset.aosDelay;
        if (!delay && el.dataset.reveal === "stagger" && el.parentElement) {
          const n = Array.from(el.parentElement.children)
            .filter((c) => (c as HTMLElement).dataset.reveal === "stagger")
            .indexOf(el);
          delay = String(Math.min(Math.max(n, 0), 5) * 60);
        }
        return delay;
      });

      pending.forEach((el, i) => {
        if (initial && tops[i] < vh * 0.95) {
          el.classList.add("is-in", "is-instant");
          return;
        }
        if (delays[i]) el.style.setProperty("--d", delays[i] + "ms");
        if (io) io.observe(el);
        else el.classList.add("is-in");
      });
    };

    const initRaf = requestAnimationFrame(() => {
      prepare(true);
      document.documentElement.classList.add("js");
    });

    // If the logo image is not available, show its clean alt text without the static BrandSquares icon.
    const handleLogoError = (img: HTMLImageElement) => {
      if (!img.hasAttribute("data-logo-img")) return;
      img.classList.add("hidden");
      img.parentElement?.querySelector("[data-logo-fallback]")?.classList.remove("hidden");
    };
    document.querySelectorAll<HTMLImageElement>("img[data-logo-img]").forEach((img) => {
      if (img.complete && img.naturalWidth === 0) handleLogoError(img);
    });
    const onImgError = (e: Event) => {
      if (e.target instanceof HTMLImageElement) handleLogoError(e.target);
    };
    document.addEventListener("error", onImgError, true);

    // Only re-scan when actual element nodes are inserted (ignores CountUp text mutations).
    let raf = 0;
    const mo = new MutationObserver((mutations) => {
      let hasElements = false;
      for (const m of mutations) {
        for (let i = 0; i < m.addedNodes.length; i++) {
          if (m.addedNodes[i].nodeType === 1) {
            hasElements = true;
            break;
          }
        }
        if (hasElements) break;
      }
      if (!hasElements) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => prepare(false));
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("error", onImgError, true);
      mo.disconnect();
      io?.disconnect();
      cancelAnimationFrame(initRaf);
      cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}

export function Runtime() {
  const { layout, openEnquiry, openVideo, closeEnquiry, closeVideo, enquiryOpen, video } = useSite();

  useEffect(() => {
    window.__taReady = true;
  }, []);

  // Load decorative hero background videos only on desktop after initial paint/idle so mobile LCP stays fast.
  useEffect(() => {
    if (
      !("IntersectionObserver" in window) ||
      !window.matchMedia("(min-width: 768px)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    ) {
      return;
    }
    const videos = document.querySelectorAll<HTMLVideoElement>("video[data-hero-video]");
    if (!videos.length) return;

    let io: IntersectionObserver | null = null;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    let idleId = 0;
    let timerId = 0;

    const bootVideos = () => {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const vid = entry.target as HTMLVideoElement;
            if (entry.isIntersecting) {
              if (!vid.getAttribute("src") && vid.dataset.src) {
                vid.addEventListener("loadeddata", () => vid.classList.remove("opacity-0"), { once: true });
                vid.src = vid.dataset.src;
              }
              vid.play().catch(() => { });
            } else {
              vid.pause();
            }
          });
        },
        { threshold: 0.01 },
      );
      videos.forEach((v) => io?.observe(v));
    };

    if (typeof w.requestIdleCallback === "function") idleId = w.requestIdleCallback(bootVideos, { timeout: 1800 });
    else timerId = window.setTimeout(bootVideos, 1200);

    return () => {
      if (idleId && typeof w.cancelIdleCallback === "function") w.cancelIdleCallback(idleId);
      if (timerId) window.clearTimeout(timerId);
      io?.disconnect();
    };
  }, []);

  // Defer third-party analytics and reCAPTCHA v3 until idle or first interaction to reduce mobile TBT.
  useEffect(() => {
    const s = layout.settings;
    if (!s.gtm_id && !s.ga4_id && !s.meta_pixel_id && !s.recaptcha_site_key) return;

    let loaded = false;
    let timerId = 0;
    const events: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "scroll", "touchstart"];

    const loadScript = (id: string, src: string, asyncAttr = true) => {
      if (document.getElementById(id)) return;
      const el = document.createElement("script");
      el.id = id;
      el.src = src;
      el.async = asyncAttr;
      document.head.appendChild(el);
    };

    const initTrackers = () => {
      if (loaded) return;
      loaded = true;
      events.forEach((ev) => window.removeEventListener(ev, initTrackers));
      window.clearTimeout(timerId);

      if (s.gtm_id) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        loadScript("ta-gtm", `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(s.gtm_id)}`);
      } else if (s.ga4_id) {
        const dl = (window.dataLayer = window.dataLayer || []);
        const gtag = (...args: unknown[]) => {
          dl.push(args as unknown as Record<string, unknown>);
        };
        gtag("js", new Date());
        gtag("config", s.ga4_id);
        loadScript("ta-ga4", `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(s.ga4_id)}`);
      }

      if (s.meta_pixel_id) {
        type FbqFn = ((...args: unknown[]) => void) & {
          callMethod?: (...args: unknown[]) => void;
          queue?: unknown[];
          push?: FbqFn;
          loaded?: boolean;
          version?: string;
        };
        const w = window as Window & { fbq?: FbqFn; _fbq?: FbqFn };
        if (!w.fbq) {
          const n: FbqFn = (...args: unknown[]) => {
            if (n.callMethod) n.callMethod(...args);
            else n.queue?.push(args);
          };
          n.queue = [];
          n.push = n;
          n.loaded = true;
          n.version = "2.0";
          w.fbq = n;
          if (!w._fbq) w._fbq = n;
          loadScript("ta-fb-pixel", "https://connect.facebook.net/en_US/fbevents.js");
        }
        w.fbq?.("init", s.meta_pixel_id);
        w.fbq?.("track", "PageView");
      }

      if (s.recaptcha_site_key) {
        loadScript("ta-recaptcha", `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(s.recaptcha_site_key)}`);
      }
    };

    events.forEach((ev) => window.addEventListener(ev, initTrackers, { passive: true, once: true }));
    timerId = window.setTimeout(initTrackers, 6500);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, initTrackers));
      window.clearTimeout(timerId);
    };
  }, [layout.settings]);

  // Spotlight + magnetic buttons (fine pointers only, paused during active scroll to avoid layout/paint lag).
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(pointer: fine)").matches) return;
    let raf = 0;
    let scrolling = false;
    let scrollTimer = 0;
    let magnet: HTMLElement | null = null;
    let lastX = 0;
    let lastY = 0;
    let lastTarget: Element | null = null;

    const onScroll = () => {
      scrolling = true;
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        scrolling = false;
      }, 120);
    };

    const move = (e: PointerEvent) => {
      if (scrolling) return;
      lastX = e.clientX;
      lastY = e.clientY;
      lastTarget = e.target as Element | null;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (scrolling) return;
        const m = lastTarget?.closest?.<HTMLElement>("[data-magnetic]") ?? null;
        if (magnet && magnet !== m) magnet.style.translate = "";
        magnet = m;
        if (m) {
          const r = m.getBoundingClientRect();
          m.style.translate = `${(lastX - r.left - r.width / 2) * 0.22}px ${(lastY - r.top - r.height / 2) * 0.3}px`;
        }
        const card = lastTarget?.closest?.<HTMLElement>(".spotlight");
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${Math.round(lastX - r.left)}px`);
        card.style.setProperty("--my", `${Math.round(lastY - r.top)}px`);
      });
    };
    const leave = () => {
      if (magnet) magnet.style.translate = "";
      magnet = null;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(scrollTimer);
      cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  // Click delegation: popup / video triggers + conversion tracking.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("a, button");
      if (!el) return;
      const href = el.getAttribute("href") || "";
      if (el.matches("[data-enquiry], a[href$='#enquiry-popup']")) {
        e.preventDefault();
        openEnquiry(el.dataset.enquiry || el.dataset.cta || "link");
        return;
      }
      if (el.dataset.video !== undefined) {
        e.preventDefault();
        openVideo(el.dataset.video);
        return;
      }
      if (href.startsWith("tel:")) track("phone_click", { link_url: href, link_text: (el.textContent || "").trim().slice(0, 60) });
      else if (href.includes("wa.me") || href.includes("whatsapp.com")) track("whatsapp_click", { link_url: href });
      else if (el.dataset.cta !== undefined) track("cta_click", { cta_label: el.dataset.cta || (el.textContent || "").trim().slice(0, 60), link_url: href });
    };
    // Capture phase so the popup opens before <Link> starts a navigation.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [openEnquiry, openVideo]);

  useEffect(() => {
    if (!enquiryOpen && !video.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      closeEnquiry();
      closeVideo();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enquiryOpen, video.open, closeEnquiry, closeVideo]);

  // First-touch UTM parameters, sent along with the lead form.
  useEffect(() => {
    if (storage.get("sessionStorage", "ta_utm")) return;
    const params = new URLSearchParams(location.search);
    const utm: Record<string, string> = {};
    for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid"]) {
      const v = params.get(k);
      if (v) utm[k] = v.slice(0, 150);
    }
    if (Object.keys(utm).length) storage.set("sessionStorage", "ta_utm", JSON.stringify(utm));
  }, []);

  // Automatic popup: once per visit, never after an enquiry, after N seconds or on exit intent (desktop).
  useEffect(() => {
    const s = layout.settings;
    if (!s.popup_enabled) return;
    if (storage.get("sessionStorage", "ta_popup_seen") || storage.get("localStorage", "ta_enquired")) return;
    const fire = (src: string) => {
      if (storage.get("sessionStorage", "ta_popup_seen") || document.documentElement.classList.contains("overflow-hidden")) return;
      openEnquiry(src);
    };
    const delay = Math.max(5, parseInt(String(s.popup_delay ?? 25), 10) || 25) * 1000;
    const timer = window.setTimeout(() => fire("timer"), delay);
    const exit = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY <= 0) fire("exit-intent");
    };
    if (window.matchMedia("(pointer: fine)").matches) document.addEventListener("mouseout", exit);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mouseout", exit);
    };
  }, [layout.settings, openEnquiry]);

  return null;
}
