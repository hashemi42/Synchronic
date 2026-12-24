"use client";

import type { ReactNode } from "react";
import { usePathname } from "@/i18n/navigation";

/**
 * The bar itself: white over the chart, floating over the map. It goes by the address and not by what
 * is in the document, because Next keeps the page just left there, hidden, after a move between views.
 */
export function TopBarShell({ children }: { children: ReactNode }) {
  const floating = usePathname().startsWith("/map");
  return <header className={`top-bar ${floating ? "top-bar-floating" : "border-b border-hairline bg-surface"}`}>{children}</header>;
}
