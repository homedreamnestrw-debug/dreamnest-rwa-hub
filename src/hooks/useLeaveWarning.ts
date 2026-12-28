import { useEffect } from "react";

const QUESTION = "Your changes are not saved. Leave this page without saving?";

/** Asks before unsaved work is lost: closing the tab, or following a link inside the app. */
export function useLeaveWarning(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const closing = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const click = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || e.ctrlKey || e.metaKey || link.origin !== location.origin || link.pathname === location.pathname) return;
      if (!window.confirm(QUESTION)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", closing);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", closing);
      document.removeEventListener("click", click, true);
    };
  }, [on]);
}
