import { useLayoutEffect } from "react";
import { useOutletContext } from "react-router-dom";

export type AdminOutletContext = { setBottomNavHidden: (hidden: boolean) => void };

/** Hides the phone quick access bar while a page needs the whole screen, such as the POS checkout. */
export function useHideAdminBottomNav(hidden: boolean) {
  const setBottomNavHidden = useOutletContext<AdminOutletContext | null>()?.setBottomNavHidden;
  useLayoutEffect(() => {
    if (!hidden || !setBottomNavHidden) return;
    setBottomNavHidden(true);
    return () => setBottomNavHidden(false);
  }, [hidden, setBottomNavHidden]);
}
