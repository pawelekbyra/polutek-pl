import { useState } from "react";

/**
 * Whether the server's snapshot of the viewer (likes, subscription, saved position) may still be used for the open
 * video. It is from the page load: once the viewer has moved to another video it is stale, and coming back must ask
 * the API again (an old position would overwrite the newer one).
 */
export function useServerSnapshot(serverVideoId: string | null | undefined, selectedVideoId: string | undefined): boolean {
  const [left, setLeft] = useState(false);
  if (!left && serverVideoId && selectedVideoId && selectedVideoId !== serverVideoId) setLeft(true);
  return !left && selectedVideoId === serverVideoId;
}
