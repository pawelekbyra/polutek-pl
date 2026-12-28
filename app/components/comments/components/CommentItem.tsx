"use client";

import React, { useState, useRef, useEffect } from "react";
import { formatDistance, intlFormatDistance } from "date-fns";
import { dateFnsLocale } from "@/lib/i18n/date-locale";
import type { Locale } from "@/lib/i18n/routing";
import { useOptionalTx } from "@/lib/i18n/language-context";
import { Pin } from "lucide-react";
import { Trash2, Heart, MoreVertical, Edit, Flag } from "../../icons";
import { cn } from "@/lib/utils";
import { CommentView, getAuthorBadge } from "../types";
import { roleRingClass } from "@/lib/role-badge";
import { SafeAvatar } from "../../SafeAvatar";
import { ReportDialog } from "./ReportDialog";
import { DeleteCommentDialog } from "./DeleteCommentDialog";
import { UserProfileCard } from "./UserProfileCard";
import {
  CommentReportReasonDto,
  DELETED_COMMENT_AUTHOR_NAME,
} from "@/lib/modules/comments/domain/comment-frontend.dto";
import { useToast } from "@/app/hooks/useToast";
import { CommentReactions } from "./CommentReactions";
import { AuthorBadge } from "./AuthorBadge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useRenderClock } from "../../RenderClock";
import { useLongPress } from "../hooks/useLongPress";
import { consumeCommentDeepLink } from "../deep-link";
import { useCommentDeepLinkRevision } from "../useCommentDeepLinkRevision";
import { commentErrorText } from "../comment-errors";

interface CommentItemProps {
  comment: CommentView;
  userProfile: { id?: string; imageUrl?: string | null } | null;
  language: Locale;
  t: Record<string, string>;
  canComment: boolean;
  onLike: (id: string) => void;
  onDislike: (id: string) => void;
  onReply: (id: string) => void;
  onDelete: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  /** Resolves when the edit is saved; the editor stays open with an error when it rejects. */
  onEdit: (id: string, text: string) => Promise<void> | void;
  /** Resolves when the report is stored; the dialog shows the error when it rejects. */
  onReport: (id: string, reason: CommentReportReasonDto, note?: string) => Promise<void> | void;
  isReactionPending: boolean;
  isReply?: boolean;
  /** The thread's "show replies" button: it sits in the action row, next to the reactions (owner, 2026-12-28). */
  repliesToggle?: React.ReactNode;
}


/** A reply looks exactly like a comment; only the thread's indent sets it apart (owner decision 2026-12-26). */
const AVATAR_SIZE = 44;
/** Phones (below 768px) show everything about 7% smaller than tablets and desktop, 41 px avatar included (owner decision 2026-12-27). */
const AVATAR_BOX = "h-[41px] w-[41px] md:h-11 md:w-11";
/**
 * The avatar column starts lower than the row, so the visible top of the avatar (its ring reaches 4 px above the image)
 * lines up with the top of the nick's capital letters. The badge under the avatar goes with it.
 */
const AVATAR_COLUMN_NUDGE = "mt-[6.75px] md:mt-[7.5px]";

function formatCommentAge(date: Date, language: Locale, now: Date) {
  const formatted = formatDistance(date, now, {
    addSuffix: true,
    locale: dateFnsLocale(language),
  });

  return language === "pl" ? formatted.replace("około", "ok.") : formatted;
}

/** Replies are narrow on phones (two avatars deep): the short form ("2 mies. temu") leaves the room to the name. */
function formatReplyAge(date: Date, language: Locale, now: Date) {
  return intlFormatDistance(date, now, { locale: language, style: "short", numeric: "always" });
}

function CommentItemComponent({
  comment,
  userProfile,
  language,
  t,
  canComment,
  onLike,
  onDislike,
  onReply,
  onDelete,
  onPin,
  onEdit,
  onReport,
  isReactionPending,
  isReply = false,
  repliesToggle
}: CommentItemProps) {
  const tx = useOptionalTx(language);
  const isDeletedForPublic = comment.status === 'DELETED';

  const authorBadge = getAuthorBadge(comment.author);
  // Decorative ring (a box-shadow, nothing for assistive tech): black with a blue glow for the creator, amber for VIP. getAuthorBadge lets the
  // creator win over VIP, so a creator who is also VIP keeps the creator ring. Same width and offset for both, so no layout shift.
  // Width, offset and colours are shared with the top bar (lib/role-badge.ts).
  const avatarRing = authorBadge ? roleRingClass(authorBadge) : undefined;
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(comment.text || "");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  // Edit, delete and pin are the actions people reach for on their own comments or as moderators: those get a
  // quiet visible button. Reporting someone else's comment is rare, so a plain viewer on a touch screen gets no
  // button at all and holds the comment instead (with a mouse the button still shows on hover).
  const hasPrimaryActions = comment.viewerCanEdit || comment.viewerCanDelete || (!isReply && comment.viewerCanPin);
  const hasAnyAction = hasPrimaryActions || comment.viewerCanReport;
  const longPress = useLongPress(() => setShowMenu(true), Boolean(userProfile) && hasAnyAction && !isEditing);
  const [isReportDialogOpen, setIsReportDialogOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const toast = useToast();

  const reactionsDisabled = !userProfile || !canComment || isReactionPending;
  // The viewer's own comments always show the viewer's CURRENT avatar: the list lives in the browser's
  // cache with the avatar address it had when the page loaded, so a freshly changed avatar would
  // otherwise stay old under the earlier comments until the next reload.
  const avatarSrc =
    userProfile?.id && comment.author?.id === userProfile.id && userProfile.imageUrl
      ? userProfile.imageUrl
      : comment.author?.imageUrl;
  // The profile card opens for real accounts only: a deleted user (neutral name, no avatar) and
  // a comment without an author have nobody to show.
  const profileName = comment.author?.displayName || tx("Użytkownik", "User");
  const canOpenProfile = Boolean(
    comment.author?.id && comment.author.displayName !== DELETED_COMMENT_AUTHOR_NAME,
  );
  const openProfileLabel = tx("Otwórz profil użytkownika {0}", "Open {0}'s profile", profileName);
  const profileTriggerRing =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] motion-reduce:transition-none";
  // Creator heart: shown to everyone, set only from the admin panel (decision 8, docs/architecture/admin-phase5.md).
  const isHearted = comment.isHearted === true;
  const deepLinkRevision = useCommentDeepLinkRevision();
  const [isHighlighted, setIsHighlighted] = useState(false);
  const commentRef = useRef<HTMLDivElement>(null);
  // Server render time during hydration, live time after (RenderClock): no text swap on load.
  const now = useRenderClock();

  useEffect(() => {
    if (typeof window !== "undefined" && consumeCommentDeepLink(comment.id)) {
      setIsHighlighted(true);
      commentRef.current?.focus({ preventScroll: true });
      const shouldReduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const scrollToComment = (behavior: ScrollBehavior) =>
        commentRef.current?.scrollIntoView({ behavior, block: "center" });
      scrollToComment(shouldReduceMotion ? "auto" : "smooth");
      // The player and thumbnails above are still settling: look once more so the comment stays centered.
      const settle = setTimeout(() => scrollToComment("auto"), 700);
      const timer = setTimeout(() => setIsHighlighted(false), 3000);
      return () => {
        clearTimeout(settle);
        clearTimeout(timer);
        setIsHighlighted(false);
      };
    }
  }, [comment.id, deepLinkRevision]);

  const startEditing = () => {
    setEditText(comment.text || "");
    setEditError(null);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editText.trim() || editText === comment.text || isSavingEdit) return;
    setIsSavingEdit(true);
    setEditError(null);
    try {
      await onEdit(comment.id, editText);
      setIsEditing(false);
    } catch (error) {
      // Keep the editor and the typed text so nothing is lost.
      setEditError(commentErrorText(error, tx, tx("Nie udało się zapisać zmian.", "Could not save your changes.")));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const submitReport = async (reason: CommentReportReasonDto, note?: string) => {
    await onReport(comment.id, reason, note);
    toast(
      tx("Dziękujemy, zgłoszenie zostało wysłane.", "Thanks, your report was sent."),
      "success",
    );
  };

  if (isDeletedForPublic) return null;

  const createdAtDate = comment.createdAt
    ? new Date(comment.createdAt)
    : null;
  const validCreatedAt =
    createdAtDate && !Number.isNaN(createdAtDate.getTime())
      ? createdAtDate
      : null;
  const relativeCreatedAt = now
    ? validCreatedAt
      ? (isReply ? formatReplyAge : formatCommentAge)(validCreatedAt, language, now)
      : isReply
        ? t.justNow
        : tx("niedawno", "recently")
    : "";
  const menuItemClassName =
    "min-h-10 gap-2 rounded-xl px-3 py-2 text-sm text-[var(--chan-ink)] focus:bg-[var(--chan-surface)] focus:text-[var(--chan-ink)]";

  // Layout (one source of spacing, no vertical padding on the item itself; the list's gap owns
  // the space between comments): avatar 41 px + 11 px gap, name line 17 px,
  // 2 px to the text (13/18.5; name 13 bold, date 11.25: owner, 2026-12-26), then the actions, whose like icon lines up with the text edge.
  // The actions sit on the badge's line for one AND two lines of text (owner decision 2026-12-26):
  // the text always reserves two lines, and the 32 px row is pulled up 4.875 px so its middle (67.1 px) is the badge's
  // middle. Desktop (lg): avatar 44 + 12, name 14/18, text 14/20, date 12, row pulled up 5.25 px. From the third line on, the actions simply follow the text.
  return (
    <div
      id={`comment-${comment.id}`}
      ref={commentRef}
      tabIndex={-1}
      className={cn(
        "relative flex items-start gap-[11px] rounded-lg md:gap-3 transition-colors duration-300 motion-reduce:transition-none",
        isReply ? "group/reply" : "group/comment",
        isHighlighted && "-mx-2 bg-[var(--chan-blue-soft)]/60 px-2",
      )}
    >
      {/* Badges live under the avatar (never next to the name). The column is exactly as wide as the avatar and the pill
          hangs centred from a zero-width slot, so it never changes the column width or the text alignment; the slot only
          reserves its own height under the avatar. */}
      <div className={cn("relative z-[5] w-[41px] shrink-0 md:w-11", AVATAR_COLUMN_NUDGE)}>
        <div className={cn("relative", AVATAR_BOX)}>
        {canOpenProfile ? (
          <button
            type="button"
            onClick={() => setIsProfileOpen(true)}
            aria-haspopup="dialog"
            aria-label={openProfileLabel}
            tabIndex={-1}
            className={cn("block cursor-pointer rounded-full transition-opacity hover:opacity-90", profileTriggerRing)}
          >
            <SafeAvatar
              src={avatarSrc}
              alt={comment.author?.displayName || "Avatar"}
              size={AVATAR_SIZE}
              className={cn("max-md:!h-[41px] max-md:!w-[41px] border border-[var(--chan-line)]", avatarRing)}
            />
          </button>
        ) : (
          <SafeAvatar
            src={avatarSrc}
            alt={comment.author?.displayName || "Avatar"}
            size={AVATAR_SIZE}
            className={cn("max-md:!h-[41px] max-md:!w-[41px] border border-[var(--chan-line)]", avatarRing)}
          />
        )}
        </div>
        {authorBadge && (
          <div data-badge-slot="" className="relative mt-[5.5px] flex h-4 w-[41px] justify-center md:mt-1.5 md:h-[17px] md:w-11">
            <div className="absolute top-0 left-1/2 -translate-x-1/2">
              <AuthorBadge kind={authorBadge} language={language} />
            </div>
          </div>
        )}
      </div>
      <div className="relative z-[5] min-w-0 flex-1">
        <div className={cn("relative flex items-start justify-between", userProfile && "pr-9")}>
          <div className="flex min-w-0 items-center gap-1.5">
            {canOpenProfile ? (
              <button
                type="button"
                onClick={() => setIsProfileOpen(true)}
                aria-haspopup="dialog"
                className={cn(
                  "-my-1 min-w-0 cursor-pointer truncate rounded-sm py-1 text-left text-[13px] font-bold leading-[17px] md:text-[14px] md:leading-[18px] text-[var(--chan-ink)] hover:underline",
                  profileTriggerRing,
                )}
              >
                {profileName}
              </button>
            ) : (
              <span className="truncate text-[13px] font-bold leading-[17px] md:text-[14px] md:leading-[18px] text-[var(--chan-ink)]">
                {profileName}
              </span>
            )}
            <time
              className="shrink-0 whitespace-nowrap text-[11.25px] leading-[17px] md:text-[12px] md:leading-[18px] text-[var(--chan-muted)]"
              dateTime={validCreatedAt ? comment.createdAt : undefined}
            >
              {relativeCreatedAt}
            </time>
            {!isReply && comment.isPinned && (
              <span
                role="img"
                aria-label={tx("Przypięty", "Pinned")}
                className="inline-flex shrink-0 text-[var(--chan-blue)]"
              >
                <Pin size={11} aria-hidden="true" className="fill-[var(--chan-blue)]" />
              </span>
            )}
          </div>
          {userProfile && (
            <DropdownMenu open={showMenu} onOpenChange={setShowMenu}>
              <DropdownMenuTrigger
                className={cn(
                  "absolute -top-[9px] right-0 grid h-9 w-9 place-items-center rounded-full text-[var(--chan-muted-2)] transition-[opacity,background-color,color] hover:bg-[var(--chan-surface)] hover:text-[var(--chan-ink)] focus-visible:bg-[var(--chan-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] motion-reduce:transition-none",
                  // Revealed on hover where hover exists. On a touch screen it shows (quietly) only when there is
                  // something to do beyond reporting; otherwise it stays out of sight and out of reach.
                  hasPrimaryActions
                    ? showMenu
                      ? "opacity-100"
                      : "opacity-100 [@media(hover:hover)]:opacity-0 group-hover/comment:opacity-100 group-hover/reply:opacity-100 group-focus-within/comment:opacity-100 group-focus-within/reply:opacity-100 focus:opacity-100"
                    : "pointer-events-none opacity-0 [@media(hover:hover)]:pointer-events-auto group-hover/comment:opacity-100 group-hover/reply:opacity-100 group-focus-within/comment:opacity-100 group-focus-within/reply:opacity-100 focus:opacity-100",
                )}
                aria-label={
                  tx("Akcje komentarza", "Comment actions")
                }
              >
                <MoreVertical aria-hidden="true" size={14} />
              </DropdownMenuTrigger>

              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="z-[1100] w-52 rounded-2xl border border-[var(--chan-line)] bg-[var(--chan-card)] p-1.5 text-[var(--chan-ink)] shadow-[0_14px_34px_-16px_rgba(15,23,42,0.3)] ring-0"
              >
                {comment.viewerCanEdit && (
                  <DropdownMenuItem
                    onClick={startEditing}
                    className={menuItemClassName}
                  >
                    <Edit aria-hidden="true" size={14} />
                    {tx("Edytuj", "Edit")}
                  </DropdownMenuItem>
                )}
                {comment.viewerCanDelete && (
                  <DropdownMenuItem
                    onClick={() => setIsDeleteDialogOpen(true)}
                    className={cn(menuItemClassName, "text-[var(--chan-muted-2)]")}
                  >
                    <Trash2 aria-hidden="true" size={14} />
                    {tx("Usuń", "Delete")}
                  </DropdownMenuItem>
                )}
                {comment.viewerCanReport && (
                  <DropdownMenuItem
                    onClick={() => setIsReportDialogOpen(true)}
                    className={menuItemClassName}
                  >
                    <Flag aria-hidden="true" size={14} />
                    {tx("Zgłoś", "Report")}
                  </DropdownMenuItem>
                )}
                {!isReply && comment.viewerCanPin && (
                  <DropdownMenuItem
                    onClick={() => onPin(comment.id, !comment.isPinned)}
                    className={menuItemClassName}
                  >
                    <Pin aria-hidden="true" size={16} />
                    {comment.isPinned
                      ? tx("Odepnij", "Unpin")
                      : tx("Przypnij", "Pin")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {isEditing ? (
          <div className="mt-1 space-y-2">
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  cancelEditing();
                } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void saveEdit();
                }
              }}
              aria-label={tx("Edytuj komentarz", "Edit comment")}
              aria-invalid={Boolean(editError)}
              readOnly={isSavingEdit}
              className="w-full rounded-md border border-[var(--chan-line)] bg-[var(--chan-card)] p-2 text-sm text-[var(--chan-ink)] shadow-[0_1px_0_rgba(15,15,15,0.10),0_6px_14px_rgba(15,15,15,0.06)] focus:outline-none focus:ring-2 focus:ring-[var(--chan-ink)]/20"
              autoFocus
            />
            {editError && (
              <p role="alert" className="text-xs font-bold text-red-700">
                {editError}
              </p>
            )}
            <div className="flex gap-2">
               <button
                type="button"
                onClick={cancelEditing}
                className="text-xs font-bold px-3 py-1 rounded-md hover:bg-[var(--chan-surface)]"
               >
                 {t.cancel}
               </button>
               <button
                type="button"
                onClick={() => void saveEdit()}
                disabled={!editText.trim() || editText === comment.text || isSavingEdit}
                className="text-xs font-bold px-3 py-1 bg-[var(--chan-blue)] text-white rounded-md hover:brightness-110 disabled:opacity-50"
               >
                 {tx("Zapisz", "Save")}
               </button>
            </div>
          </div>
        ) : (
          <p
            {...longPress}
            className="mt-0.5 min-h-[37px] md:min-h-10 whitespace-pre-wrap break-words text-[13px] leading-[18.5px] md:text-[14px] md:leading-5 text-[var(--chan-ink)] pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
          >
            {comment.text}
          </p>
        )}

        {canOpenProfile && (
          <UserProfileCard
            open={isProfileOpen}
            onOpenChange={setIsProfileOpen}
            language={language}
            displayName={profileName}
            avatarSrc={avatarSrc}
            badge={authorBadge}
          />
        )}

        <DeleteCommentDialog
          isOpen={isDeleteDialogOpen}
          onClose={() => setIsDeleteDialogOpen(false)}
          onConfirm={() => onDelete(comment.id)}
          language={language}
        />

        <ReportDialog
          isOpen={isReportDialogOpen}
          onClose={() => setIsReportDialogOpen(false)}
          language={language}
          onSubmit={submitReport}
        />

        {/* -ml-2 cancels the buttons' own padding so the like icon lines up with the text. */}
        <div className={cn("-ml-2 flex min-w-0 flex-wrap items-center gap-x-0.5", isEditing ? "mt-1" : "-mt-[4.875px] md:-mt-[5.25px]")}>
          <CommentReactions
            commentId={comment.id}
            likesCount={comment.likesCount}
            viewerReaction={comment.viewerReaction}
            disabled={reactionsDisabled}
            language={language}
            onLike={onLike}
            onDislike={onDislike}
          />

          {isHearted && (
            <span
              aria-label={tx("Serce twórcy", "Creator heart")}
              className="inline-flex h-8 items-center px-1 text-[var(--chan-amber-strong)]"
              role="img"
            >
              <Heart
                size={14}
                className="fill-[var(--chan-amber-strong)] text-[var(--chan-amber-strong)]"
                aria-hidden="true"
              />
            </span>
          )}

          {!isReply && canComment && (
            <button
              type="button"
              onClick={() => userProfile && onReply(comment.id)}
              className="h-8 rounded-lg px-1.5 text-[11.5px] md:text-[12px] font-bold text-[var(--chan-ink)] transition-colors hover:bg-[var(--chan-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] motion-reduce:transition-none"
            >
              {t.reply || "Odpowiedz"}
            </button>
          )}

          {repliesToggle}
        </div>
      </div>
    </div>
  );
}

export const CommentItem = React.memo(CommentItemComponent);
