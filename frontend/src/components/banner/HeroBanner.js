import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import useTranslation from "next-translate/useTranslation";
import { mergeHomepage } from "@utils/homepageDefaults";
import { isRetiredMediaUrl } from "@utils/brandAssets";

const FALLBACK_HERO_VIDEO = "/v1.mp4";
const FALLBACK_MOBILE_HERO_VIDEO = "/v1-mobile.mp4";
const HERO_POSTER = "/v1-poster.jpg";
// Never stream raw Cloudinary videos for the homepage hero banner.
// Cloudinary Free tier has strict bandwidth (25 GB/mo); streaming a raw video exhausts credits rapidly.
// Keep hero videos locally in /public (~1.65 MB mobile / ~2.9 MB desktop) for 0 Cloudinary bandwidth.
const usableVideo = (src) => {
  if (!src || typeof src !== "string") return null;
  const trimmed = src.trim();
  if (trimmed.includes("res.cloudinary.com")) return null;
  if (isRetiredMediaUrl(trimmed)) return null;
  // Always use the new Sanjana Manchanda video (/v1.mp4) instead of the old legacy video (/main.mp4)
  if (trimmed === "/main.mp4") return "/v1.mp4";
  return trimmed;
};

const HeroBanner = ({ homepage: homepageProp }) => {
  const homepage = mergeHomepage(homepageProp);
  const { t } = useTranslation("common");
  const containerRef = React.useRef(null);
  const videoRef = React.useRef(null);

  const rawWelcome = homepage.heroWelcome || t("hero_welcome_text");
  const rawWelcomeStr =
    typeof rawWelcome === "string"
      ? rawWelcome
      : (rawWelcome?.en || rawWelcome?.hi || "");
  const welcomeText =
    !rawWelcomeStr || rawWelcomeStr.trim().toLowerCase() === "welcome"
      ? "Welcome to"
      : rawWelcomeStr;
  const brandText = homepage.heroBrandName || t("hero_brand_text");

  const desktopVideo = usableVideo(homepage.heroVideo) || FALLBACK_HERO_VIDEO;
  const customMobile = usableVideo(homepage.heroMobileVideo);
  const mobileVideo =
    customMobile || (desktopVideo === FALLBACK_HERO_VIDEO ? FALLBACK_MOBILE_HERO_VIDEO : desktopVideo);

  const [activeSrc, setActiveSrc] = React.useState(null);
  const [videoReady, setVideoReady] = React.useState(false);

  // Pick a single device-appropriate local source on mount so mobile never downloads desktop's larger file.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    setActiveSrc(isMobile ? mobileVideo : desktopVideo);
    setVideoReady(false);
  }, [desktopVideo, mobileVideo]);

  // Pause hero video when scrolled out of view to free mobile GPU/decoder during category scrolling.
  React.useEffect(() => {
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container || !video || typeof IntersectionObserver === "undefined") return;

    const obs = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) {
          video.play().catch(() => null);
        } else {
          video.pause();
        }
      },
      { threshold: 0.05 }
    );
    obs.observe(container);
    return () => obs.disconnect();
  }, [activeSrc]);

  const handleVideoError = () => {
    if (activeSrc && activeSrc !== FALLBACK_HERO_VIDEO) {
      setActiveSrc(FALLBACK_HERO_VIDEO);
    }
  };

  return (
    <div
      ref={containerRef}
      id="hero-section"
      className="relative w-full h-[50vh] min-h-[350px] max-h-[440px] sm:h-[58vh] sm:min-h-[420px] sm:max-h-[520px] md:h-[75vh] md:min-h-[520px] md:max-h-[700px] lg:h-[80vh] lg:max-h-[760px] bg-[#1a1412] overflow-hidden flex items-center justify-center"
    >
      {/* ── 1. INSTANT POSTER (renders immediately on SSR/0ms — zero grey placeholder) ── */}
      <img
        src={HERO_POSTER}
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover object-center z-0 pointer-events-none"
      />

      {/* ── 2. SINGLE LOCAL VIDEO (mobile ~1.65 MB / desktop ~2.9 MB, faststart) ── */}
      {activeSrc && (
        <video
          ref={videoRef}
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          poster={HERO_POSTER}
          onLoadedData={() => setVideoReady(true)}
          onPlaying={() => setVideoReady(true)}
          onError={handleVideoError}
          className={`absolute inset-0 w-full h-full object-cover object-center z-[1] pointer-events-none transition-opacity duration-500 ${
            videoReady ? "opacity-100" : "opacity-0"
          }`}
          src={activeSrc}
        />
      )}

      {/* ── 3. DARK OVERLAY FOR READABILITY ── */}
      <div className="absolute inset-0 z-[2] bg-gradient-to-b from-black/70 via-black/55 to-black/75 pointer-events-none" />

      {/* ── 4. CENTERED HERO CONTENT ── */}
      <div className="relative z-10 px-4 xs:px-6 text-center text-white max-w-3xl mx-auto flex flex-col items-center justify-center">
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="text-[10px] xs:text-[11px] md:text-xs font-light uppercase tracking-[0.35em] md:tracking-[0.4em] text-white/90"
          style={{ fontFamily: "'Poppins', sans-serif" }}
        >
          {t(welcomeText)}
        </motion.p>

        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, ease: "easeOut", delay: 0.12 }}
          className="mt-2 xs:mt-3 md:mt-6 text-[1.6rem] xs:text-[1.95rem] sm:text-4xl md:text-5xl lg:text-[3.25rem] font-normal leading-[1.18] tracking-[0.03em] drop-shadow-md"
          style={{ fontFamily: "'Poppins', sans-serif" }}
        >
          {t(brandText)}
        </motion.h1>

        {homepage.heroTagline ? (
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease: "easeOut", delay: 0.25 }}
            className="mt-1.5 xs:mt-2.5 md:mt-4 text-[11px] xs:text-sm md:text-[15px] font-light tracking-[0.12em] md:tracking-[0.14em] text-white/80 max-w-[280px] xs:max-w-md mx-auto"
            style={{ fontFamily: "'Poppins', sans-serif" }}
          >
            {t(homepage.heroTagline)}
          </motion.p>
        ) : null}

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: "easeOut", delay: 0.38 }}
          className="mt-4 xs:mt-5 md:mt-8"
        >
          <Link
            href={homepage.heroCtaLink || "/search"}
            className="inline-flex items-center justify-center min-w-[190px] xs:min-w-[210px] px-5 xs:px-7 md:px-8 py-2 xs:py-2.5 md:py-3 border border-white/90 text-white text-[10px] xs:text-[11px] md:text-xs font-normal uppercase tracking-[0.2em] md:tracking-[0.22em] hover:bg-white hover:text-[#111111] transition-all duration-300 shadow-sm"
            style={{ fontFamily: "'Poppins', sans-serif" }}
          >
            {t(homepage.heroCtaText) || t("Explore Latest Collections")}
          </Link>
        </motion.div>
      </div>
    </div>
  );
};

export default HeroBanner;
