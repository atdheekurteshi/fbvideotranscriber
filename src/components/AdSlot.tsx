import { useEffect, useRef } from "react";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

const CLIENT = ((import.meta as any).env ?? {}).VITE_ADSENSE_CLIENT as string | undefined; // e.g. ca-pub-1234567890123456
const SCRIPT_ID = "adsbygoogle-js";

/**
 * Renders a responsive AdSense unit. Renders nothing until VITE_ADSENSE_CLIENT and a slot id
 * are configured, so the app works unchanged before AdSense approval.
 *
 * EU/EEA consent: AdSense requires a Google-certified CMP. Turn on Google's own
 * "Privacy & messaging" GDPR message in the AdSense dashboard; it is served by this same script.
 */
export default function AdSlot({ slot, className = "" }: { slot?: string; className?: string }) {
  const pushed = useRef(false);

  useEffect(() => {
    if (!CLIENT || !slot || pushed.current) return;
    if (!document.getElementById(SCRIPT_ID)) {
      const s = document.createElement("script");
      s.id = SCRIPT_ID;
      s.async = true;
      s.crossOrigin = "anonymous";
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(CLIENT)}`;
      document.head.appendChild(s);
    }
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      pushed.current = true;
    } catch {
      // Ad blockers or a missing script must never break the app.
    }
  }, [slot]);

  if (!CLIENT || !slot) return null;

  return (
    <div className={`w-full overflow-hidden ${className}`} aria-label="Advertisement">
      <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Advertisement</p>
      <ins
        className="adsbygoogle"
        style={{ display: "block" }}
        data-ad-client={CLIENT}
        data-ad-slot={slot}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
}
