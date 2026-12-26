/**
 * Browsers built into other apps (a link opened inside Instagram, Facebook, TikTok...). Google refuses to sign people in
 * there (`disallowed_useragent`) and passkeys usually do not work either, so the sign-in window points to a real browser.
 */
const IN_APP_BROWSER_RE = /Instagram|FBAN|FBAV|FB_IAB|Messenger|musical_ly|BytedanceWebview|TikTok|Snapchat|LinkedInApp|Pinterest\/|Twitter for|\bLine\/|;\s*wv\)/i;

export function isInAppBrowser(userAgent: string): boolean {
  return IN_APP_BROWSER_RE.test(userAgent);
}
