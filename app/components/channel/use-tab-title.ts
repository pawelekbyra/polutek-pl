"use client";

import { useEffect } from "react";

/** The browser tab reads the selected film's title. Films switch with history.pushState (no navigation), so it is set here. */
export function useTabTitle(title: string | null): void {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
