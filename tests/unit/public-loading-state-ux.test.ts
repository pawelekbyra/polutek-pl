import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("public loading/access state UX contracts", () => {
  it("keeps PremiumWrapper as the single player loading state owner after route skeletons", () => {
    const wrapper = read("app/components/PremiumWrapper.tsx");
    const player = read("app/components/VideoPlayer.tsx");

    expect(wrapper).toContain("return <PlayerLoadingState variant={variant} waitKey={videoId} />;");
    expect(wrapper).not.toContain("setMounted(true)");
    expect(player).toContain("PremiumWrapper owns the loading placeholder before this mounts");
    // The pre-mount frame shows the same dark start-up frame, never an empty box or a second
    // loader card (rendered behaviour: tests/unit/components/video-player-page-reveal.test.tsx).
    expect(player).toContain("if (!isMounted || isLoading) {");
    expect(player).toContain("<PlayerStartLoading waitKey={video.id} />");
    expect(player).not.toContain("<PlayerLoadingState");
  });

  it("uses the custom responsive Polutek player controls", () => {
    const player = read("app/components/VideoPlayer.tsx");
    // The bar is split over PolutekControls.tsx and player/controls/* (hotspot budget); read them as one.
    const controls = [
      "app/components/player/PolutekControls.tsx",
      "app/components/player/controls/ControlButtons.tsx",
      "app/components/player/controls/ScrubBar.tsx",
    ].map(read).join("\n");
    const controlsCopy = read(
      "app/components/player/polutek-controls-copy.ts",
    );
    // The control bar's CSS ("Media-chrome style player controls (mc-*)") lives in
    // globals.css, not inline in PolutekControls.tsx — this component only wires up
    // Vidstack primitives + class names, it has no <style> block of its own.
    const globalStyles = read("app/globals.css");

    expect(player).toContain("PolutekControls");
    expect(player).not.toContain("DefaultVideoLayout");

    for (const primitive of [
      "TimeSlider",
      "VolumeSlider",
      "Controls.Root",
      // The captions switch lives in player/CaptionsToggle.tsx (behaviour: captions-toggle.test.tsx).
      "CaptionsToggleButton",
      "MuteButton",
      "FullscreenButton",
      "useMediaState",
    ]) {
      expect(controls).toContain(primitive);
    }

    expect(player).toContain("<MediaProvider>");
    expect(player).toContain("<PolutekControls quietStart={autoPlayWanted} />");

    // The old "polutek-player-*" class names/pixel values below were replaced wholesale
    // by the "mc-*" (media-chrome style) rewrite in app/globals.css — confirmed via grep
    // that no "polutek-player-*" control-bar classes remain anywhere in the codebase, and
    // that this mc-* scheme is the entire visible git history for this file (not a recent
    // change). These are today's equivalents of the same responsive/accessibility intent:
    for (const responsiveContract of [
      // Buttons are 36px (44px tall on touch): above WCAG 2.2 AA's 24px Target Size (Minimum).
      "--mc-btn: 36px;",
      ".mc-btn { height:44px; }",
      // The track is a 24px hit area (44px on touch) around a 3px line that grows to 5px.
      "width:100%; height:24px;",
      ".mc-scrub { height:44px;",
      ".mc-scrub[data-focus] .mc-scrub-track { height:5px; }",
      "prefers-reduced-motion:reduce",
      // Narrow screens drop the duration, picture-in-picture and the chapters button (the last two
      // move into the settings menu).
      ".mc-duration, .mc-pip, .mc-chapters > .mc-btn { display:none; }",
      // Touch keeps the mute toggle (never hidden) and drops only the slider: the hardware buttons
      // set the level, and iOS does not let a page do it.
      "@media (hover:none) { .mc-vol-slider { display:none; } }",
    ]) {
      expect(globalStyles).toContain(responsiveContract);
    }

    expect(controlsCopy).toContain("Odtwórz ponownie");
    expect(controls).toContain("mc-center--ended");
    // Icons: the "Marker" set in one file (controls/PlayerIconSet.tsx), no lucide in the player controls.
    expect(controls).toContain("PlayerIconSet");
    expect(controls).not.toContain('from "lucide-react"');
    expect(controls).not.toContain("SeekButton");
    expect(controls).not.toContain("PIPButton");
    expect(controls).not.toContain("Cofnij 10 sekund");
    expect(controls).not.toContain("Przewiń 10 sekund");
    expect(controls).not.toContain("Obraz w obrazie");

    const videoTypes = read("app/types/video.ts");
    expect(player).toContain("type VideoTextTrackDTO");
    expect(videoTypes).toContain("export type VideoTextTrackDTO");
  });

  it("uses the branded loading indicator for thumbnail-sized states", () => {
    const loading = read("app/components/PlayerLoadingState.tsx");

    expect(loading).toContain("polutek-player-loader-mark");
    expect(loading).toContain("var(--chan-nav,#f7f9fc)");
    expect(loading).toContain("SpinnerArcIcon");
    expect(loading).not.toContain("lucide-react");
    expect(loading).not.toContain("scribble");
    expect(loading).not.toContain("spark");
    expect(loading).toContain('role="status"');
    expect(loading).toContain('aria-live="polite"');
    expect(loading).not.toContain("bg-black text-white");
  });

  it("renders channel grid thumbnails from safe summary data without mounting PremiumWrapper or VideoPlayer", () => {
    const card = read("app/components/ChannelVideoCard.tsx");

    expect(card).not.toContain("PremiumWrapper");
    expect(card).not.toContain("VideoPlayer");
    expect(card).not.toContain("/api/media-source");
    expect(card).toContain("const hasAccess = tier === \"PUBLIC\" || isLoggedIn;");
    expect(card).toContain("const lockState = !hasAccess");
    expect(card).toContain("{badge && (");
  });

  it("shows visible access CTAs with reduced-motion-safe ambient art and static compact states", () => {
    const overlay = read("app/components/AccessLockOverlay.tsx");
    const overlayStyles = read("app/components/AccessLockOverlay.module.css");

    expect(overlay).toContain("Zaloguj się");
    // No pay-to-unlock CTA: support never unlocks content (CLAUDE.md §4.4).
    expect(overlay).not.toContain("Odblokuj dostęp");
    expect(overlay).not.toContain('href="#donations"');
    expect(overlay).toContain("useReducedMotion");
    expect(overlay).not.toContain("repeat: Infinity");
    expect(overlay).not.toContain("text-transparent");
    expect(overlayStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(overlayStyles).toContain(".compact");
    expect(overlayStyles).toContain("pointer-events: none");
  });

  it("keeps comments neutral while loading and exposes readable pending labels", () => {
    const embedded = read("app/components/comments/EmbeddedComments.tsx");
    const composer = read(
      "app/components/comments/components/CommentComposer.tsx",
    );

    expect(embedded).toContain("isViewerLoading={isLoading}");
    expect(embedded).toContain("<CommentsLoadingState language={language} />");
    expect(embedded).toContain("Warming up the discussion");
    expect(embedded).toContain("motion-reduce:animate-none");
    expect(composer).toContain("Checking comment access");
    expect(composer).toContain("Sprawdzamy możliwość komentowania");
    expect(composer).toContain("Wysyłanie...");
    expect(embedded).toContain("Ładowanie...");
  });

  it("ensures LanguageContext does not use lazy initializer in useState to avoid hydration mismatch", () => {
    const content = read("app/components/LanguageContext.tsx");
    // Initial state must come from a static/server-provided value, never a lazy initializer that
    // reads localStorage during render (which would diverge from the server-rendered markup).
    expect(content).toContain('useState<Language>(forcedLanguage ?? initialLanguage ?? "pl")');
    expect(content).not.toMatch(/useState<Language>\(\(\) =>/);
    expect(content).toContain("useEffect(() => {");
    expect(content).toContain("localStorage.getItem('app-language')");
  });
});
