import { logger } from "@/lib/logger";
import React from 'react';
import { resolveTips } from '@/lib/payments/tips-availability';
import Footer from '@/app/components/Footer';
import { PublicVideoDTO } from '@/app/types/video';
import { getHomeContentCached, getHomeSelectionCached } from '@/lib/modules/channel/application/home-content.loader';
import { normalizePaymentTotals } from '@/lib/modules/users/domain/payment-totals';
import { prisma } from '@/lib/prisma';
import { auth, type ServerSession } from "@/lib/auth/server";
import { toAuthSessionSnapshot } from "@/lib/auth/session-snapshot";
import { AuthSessionSeedProvider } from "@/lib/auth/react";
import { getOrCreateCurrentUser } from '@/lib/modules/users';
import { createAppContext } from '@/lib/modules/shared/app-context';
import { getLocalizedHref, type Locale } from '@/lib/i18n/routing';
import { redirect } from 'next/navigation';
import ChannelHome from '@/app/components/ChannelHome';
import Navbar from '@/app/components/Navbar';
import { PageRevealGate } from '@/app/components/preload/PageRevealGate';
import { ChannelLayoutService } from '@/lib/modules/channel';
import {
  sidebarLayoutViewerKey,
  type SidebarLayout,
} from '@/app/components/channel/sidebar-layout-request';
import { resolvePlaybackViewerKey } from '@/app/components/preload/playback-viewer-key';
import { getHomeViewerActor, guestHomeCache, loadHeroPlaybackPlan, loadInitialComments } from './home-viewer-data';
import { getServerTx } from '@/lib/i18n/server-tx';
import { getVideoProgressSeconds, listContinueWatching } from '@/lib/modules/watch-progress';
import { isVideoFavorited } from '@/lib/modules/favorites';
import { VideoContentService } from '@/lib/modules/video/infrastructure/video-content.service';
import { getPlaylistQueue, parseListParam, parseQueueIndex, PLAYLIST_INDEX_PARAM, PLAYLIST_LIST_PARAM } from '@/lib/modules/playlists';
import { viewerPassState } from '@/lib/modules/patron-zone';

interface HomeExperienceProps {
  locale: Locale;
  /** Selected video id/slug from ?v= (optional). */
  videoId?: string;
  /** Search query from ?q= (optional, used to preserve canonical redirects). */
  q?: string;
  /** Start time from ?t= (optional, only kept across the id -> slug canonical redirect; the player reads it). */
  t?: string;
  /** Playlist context from ?list=<slug> (optional): the watch page shows that playlist's queue. */
  list?: string;
  /** 1-based place in the playlist from ?i= (optional hint; the server finds the real place by video id). */
  i?: string;
}

/**
 * The full public home/channel experience (Navbar + ChannelHome + Footer) plus
 * its per-request data loading. Rendered both by the localized home route and by
 * the temporary /logoN font bake-off pages, so the two stay pixel-identical apart
 * from the wordmark font.
 */
export default async function HomeExperience({ locale, videoId, q, t, list, i }: HomeExperienceProps) {
  const tx = await getServerTx(locale);
  // auth() and the home content are read once per request (React cache), shared with the page
  // and its metadata.
  const [session, content, selection] = await Promise.all([
    auth({ allowDegraded: true }).catch((e) => {
      logger.error("[HOME_AUTH_ERROR]", e);
      return { userId: null, sessionId: null, user: null } as ServerSession;
    }),
    getHomeContentCached(),
    getHomeSelectionCached(videoId),
  ]);

  const userId = session.userId;
  const user = session.user;
  const sessionSnapshot = toAuthSessionSnapshot(session);
  const { mainVideo, allVideos } = content.status !== 'error'
    ? content
    : { mainVideo: null, allVideos: [] as PublicVideoDTO[] };

  // Canonical URL: a video's ?v= param should always be its slug, never its raw id. Old/
  // shared links using the id still resolve (see the id-or-slug match below), but redirect
  // to the slug form so there is exactly one canonical URL per video going forward.
  if (videoId) {
    const matchedById = allVideos.find(v => v.id === videoId) ?? (selection.extraVideo?.id === videoId ? selection.extraVideo : undefined);
    if (matchedById?.slug && matchedById.slug !== videoId) {
      const canonicalParams = new URLSearchParams();
      if (q) canonicalParams.set('q', q);
      canonicalParams.set('v', matchedById.slug);
      if (t) canonicalParams.set('t', t);
      // The playlist context survives the id -> slug redirect.
      const listSlug = parseListParam(list);
      if (listSlug) {
        canonicalParams.set(PLAYLIST_LIST_PARAM, listSlug);
        const index = parseQueueIndex(i);
        if (index) canonicalParams.set(PLAYLIST_INDEX_PARAM, String(index));
      }
      redirect(`${getLocalizedHref(locale, 'home')}?${canonicalParams.toString()}`);
    }
  }

  // A `?v=` outside the home list (another channel, or not in the sidebar) was loaded with the public visibility
  // rules (getHomeSelectionCached); a hidden or unknown one has already fallen back to the hero.
  const selectedVideo = selection.selectedVideo;
  const hasContent = content.status !== 'error' && content.status !== 'empty';

  // `?list=<slug>`: the open video's playlist, with only the items this viewer may see. A hidden, private, unknown or
  // foreign list (or a video that is not in it) simply gives no queue: the page behaves as without `?list=`.
  const listSlug = parseListParam(list);
  const playlistQueue = listSlug && selectedVideo
    ? await getPlaylistQueue({ videoId: selectedVideo.id, listSlug, signedIn: Boolean(userId) }).catch((e) => {
        logger.error('[HOME_PLAYLIST_QUEUE_ERROR]', e);
        return null;
      })
    : null;

  // Sidebar layout is loaded here, with the page, rather than by a client-side fetch
  // after hydration — that fetch was one of the pieces popping in on its own. The
  // JSON round-trip gives exactly the shape `/api/channel/sidebar` returns (dates as
  // strings). On failure the client falls back to fetching it itself.
  const loadSidebarLayout = async (isStaff: boolean): Promise<SidebarLayout | null> => {
    try {
      const load = () => ChannelLayoutService.getSidebarLayout(userId ?? null, undefined, { isStaff });
      const layout = await (userId ? load() : guestHomeCache("sidebar", load, (l) => l.sections.length > 0));
      return JSON.parse(JSON.stringify(layout)) as SidebarLayout;
    } catch (e) {
      logger.error("[HOME_SIDEBAR_LAYOUT_ERROR]", e);
      return null;
    }
  };

  // Per-viewer pieces of the first view, all in parallel and all in this one response: the
  // sidebar, the first page of comments and the hero's playback plan (see home-viewer-data).
  const viewerKey = resolvePlaybackViewerKey({ isLoaded: true, userId, sessionId: session.sessionId });
  const loadViewerPieces = async () => {
    if (!hasContent || !selectedVideo) {
      return { sidebar: null, comments: null, playback: null };
    }
    const actor = await getHomeViewerActor();
    const [sidebar, comments, playback] = await Promise.all([
      loadSidebarLayout(actor?.type === 'admin'),
      loadInitialComments(selectedVideo.id, actor),
      loadHeroPlaybackPlan({ video: selectedVideo, actor, viewerKey }),
    ]);
    return { sidebar, comments, playback };
  };

  // The home list carries no descriptions (W03); the open video's one is read here, in parallel with the viewer's data,
  // and put back into the list so the first HTML shows it. Other videos fetch theirs on selection (useVideoDescription).
  const detailPromise = selectedVideo && selectedVideo.description === undefined
    ? guestHomeCache(`detail:${selectedVideo.id}`, () => VideoContentService.getPublicVideoDetail(selectedVideo.id), Boolean).catch((e) => {
        logger.error('[HOME_VIDEO_DETAIL_ERROR]', e);
        return null;
      })
    : null;

  let userDb = null;
  let initialInteraction = { liked: false, disliked: false, favorited: false };
  let initialIsSubscribed = false;
  let initialNotify = true;
  let initialProgressSeconds: number | null = null;
  let hasActivePremiumPass = false;
  let continueWatching: Awaited<ReturnType<typeof listContinueWatching>> = [];
  let viewerPieces: Awaited<ReturnType<typeof loadViewerPieces>>;

  if (userId) {
    const targetVideoId = selectedVideo?.id;

    // Loads (never creates) the viewer's row; fails closed for a missing or deleted account.
    const userCtx = createAppContext();
    const [, dbResult, like, dislike, favorited, sub, pieces, progressSeconds, shelf, passState] = await Promise.all([
      getOrCreateCurrentUser(userCtx, userId).catch((e) => {
        logger.error("[HOME_USER_FETCH_ERROR]", e);
      }),
      prisma.user.findUnique({
        where: { id: userId },
        include: { paymentTotals: true }
      }).catch(() => null),
      targetVideoId ? prisma.videoLike.findUnique({
        where: { userId_videoId: { userId, videoId: targetVideoId } }
      }).catch(() => null) : null,
      targetVideoId ? prisma.videoDislike.findUnique({
        where: { userId_videoId: { userId, videoId: targetVideoId } }
      }).catch(() => null) : null,
      targetVideoId ? isVideoFavorited(userId, targetVideoId, userCtx).catch(() => false) : false,
      selectedVideo?.creatorId ? prisma.subscription.findUnique({
        where: { userId_creatorId: { userId, creatorId: selectedVideo.creatorId } },
        select: { id: true, notify: true }
      }).catch(() => null) : null,
      loadViewerPieces(),
      // Resume watching: this viewer's own saved position and unfinished videos (never blocks the page).
      targetVideoId ? getVideoProgressSeconds(userId, targetVideoId, userCtx).catch(() => null) : null,
      listContinueWatching(userId, userCtx).catch((e) => {
        logger.error("[HOME_CONTINUE_WATCHING_ERROR]", e);
        return [];
      }),
      getHomeViewerActor().then((actor) => actor ? viewerPassState(createAppContext({ actor }), new Date()) : null).catch((e) => {
        logger.warn("[HOME_PREMIUM_PASS_STATUS_ERROR]", e instanceof Error ? e.message : String(e));
        return null;
      }),
    ]);

    userDb = dbResult;
    initialProgressSeconds = progressSeconds ?? null;
    hasActivePremiumPass = passState?.state === 'active';
    continueWatching = shelf;
    initialInteraction = { liked: !!like, disliked: !!dislike, favorited };
    initialIsSubscribed = !!sub;
    initialNotify = sub?.notify ?? true;
    viewerPieces = pieces;
  } else {
    viewerPieces = await loadViewerPieces();
  }

  const detail = detailPromise ? await detailPromise : null;
  const withDetail = <T extends PublicVideoDTO | null | undefined>(video: T): T =>
    detail && video && video.id === detail.id
      ? { ...video, description: detail.description, descriptionEn: detail.descriptionEn }
      : video;

  // One clock for every relative date in the first HTML ("3 months ago"), so the browser renders
  // the same text during hydration instead of swapping it in afterwards.
  const renderedAt = new Date().toISOString();

  const userProfile = userId ? {
    id: userId,
    email: user?.email || '',
    name: userDb?.name || user?.name || null,
    imageUrl: userDb?.imageUrl || user?.image || null,
    // Use normalized totals from UserPaymentTotal if userDb is present
    totalPaid: (userDb && 'paymentTotals' in userDb) ? normalizePaymentTotals(userDb.paymentTotals) : 0,
    role: userDb?.role || 'USER',
    initialInteraction,
    initialIsSubscribed,
    initialNotify,
    initialProgressSeconds,
    hasActivePremiumPass,
  } : null;

  if (content.status === 'error' || content.status === 'empty') {
    const isError = content.status === 'error';
    return (
      <AuthSessionSeedProvider snapshot={sessionSnapshot}>
      <div className="public-visual-shell min-h-screen bg-background text-foreground">
        <Navbar />
        <main id="main" tabIndex={-1} className="max-w-3xl mx-auto px-6 py-20 text-center focus:outline-none">
          <h1 className="text-2xl font-bold mb-4">
            {isError ? tx('Błąd wczytywania', 'Loading error') : tx('Brak materiałów', 'No videos yet')}
          </h1>
          <p className="text-[var(--chan-muted)] mb-8">
            {isError
              ? content.publicMessage
              : tx('Nie znaleziono żadnych filmów. Dodaj film w panelu admina, aby go tutaj zobaczyć.', 'No videos found. Add a video in the admin panel to see it here.')}
          </p>

          {process.env.DEBUG_HOME_CONTENT === 'true' && content.debug && (
            <div className="mt-8 p-6 bg-white border border-neutral-200 rounded-xl shadow-sm text-left font-sans text-sm">
              <h2 className="text-blue-600 font-bold mb-2 flex items-center gap-2">
                <span className="w-2 h-2 bg-blue-600 rounded-full animate-pulse"></span>
                DIAGNOSTYKA (Widoczna tylko w trybie debug)
              </h2>
              <div className="space-y-1 text-neutral-700">
                <p className="text-xs uppercase text-neutral-400 font-bold mb-2">Stage: {content.debug.stage}</p>
                <div className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-neutral-100">
                  <div>
                    <p className="text-xs uppercase text-neutral-400 font-bold">Creator Status</p>
                    <p className="font-mono text-xs">{content.debug.creatorSuccess ? 'OK' : 'FAIL'}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-neutral-400 font-bold">Videos Status</p>
                    <p className="font-mono text-xs">{content.debug.allVideosSuccess ? 'OK' : 'FAIL'}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-neutral-400 font-bold">Main Video</p>
                    <p className="font-mono text-xs">{content.debug.mainVideoId || 'NULL'}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-neutral-400 font-bold">All Videos Count</p>
                    <p className="font-mono text-xs">{content.debug.allVideosCount}</p>
                  </div>
                </div>
                <div className="mt-6 bg-neutral-900 text-neutral-300 p-4 rounded-lg font-mono text-xs">
                  <p className="mb-2 text-neutral-500"># Spróbuj naprawić dane:</p>
                  <p className="text-blue-400">npm run content:diagnose</p>
                  <p className="text-blue-400">npm run content:fix:main-creator</p>
                </div>
              </div>
            </div>
          )}
        </main>
        <Footer />
      </div>
      </AuthSessionSeedProvider>
    );
  }

  return (
    <AuthSessionSeedProvider snapshot={sessionSnapshot}>
    <PageRevealGate waitFor={['player', 'comments']}>
      <div className="public-visual-shell min-h-screen bg-background text-foreground">
        <Navbar isHome />
        <main id="main" tabIndex={-1} className="relative focus:outline-none">
          <ChannelHome
            mainVideo={withDetail(mainVideo)}
            allVideos={detail ? allVideos.map(withDetail) : allVideos}
            extraVideo={selection.extraVideo}
            currentVideoId={videoId}
            userProfile={userProfile}
            tipsEnabled={resolveTips().enabled}
            initialSidebarLayout={viewerPieces.sidebar}
            initialSidebarViewerKey={sidebarLayoutViewerKey(userId, Boolean(userId))}
            initialComments={viewerPieces.comments}
            initialPlayback={viewerPieces.playback}
            renderedAt={renderedAt}
            continueWatching={continueWatching}
            playlistQueue={playlistQueue}
          />
        </main>
        <Footer />
      </div>
    </PageRevealGate>
    </AuthSessionSeedProvider>
  );
}
