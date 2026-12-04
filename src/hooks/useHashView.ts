import { useEffect, useState } from "react";
import { navigationItems, type ViewKey } from "../components/AppShell";

// "#/analytics" -> "analytics"; a missing or unknown page falls back to Applications.
export function viewFromHash(hash: string): ViewKey {
  const key = hash.replace(/^#\/?/, "");
  return navigationItems.find((item) => item.key === key)?.key ?? "applications";
}

// The current page, kept in the URL hash so refresh, Back/Forward and links work.
export function useHashView() {
  const [view, setView] = useState(() => viewFromHash(window.location.hash));

  useEffect(() => {
    const sync = () => setView(viewFromHash(window.location.hash));
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function changeView(next: ViewKey) {
    setView(next);
    // Assigning a new hash adds a history entry; the same hash adds none.
    window.location.hash = `/${next}`;
  }

  return [view, changeView] as const;
}
