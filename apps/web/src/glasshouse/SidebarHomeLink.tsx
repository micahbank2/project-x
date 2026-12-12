import { Link, useLocation } from "@tanstack/react-router";
import { HouseIcon } from "lucide-react";

import { useSidebarMobile } from "../components/ui/sidebar";

/** The Home row at the top of T3's sidebar. Opens the Glasshouse Home screen at "#/". */
export function SidebarHomeLink() {
  const active = useLocation({ select: (location) => location.pathname === "/" });
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (
    <div className="px-2 pt-1 pb-1">
      <Link
        to="/"
        aria-current={active ? "page" : undefined}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
        }}
        className={
          "flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground " +
          (active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "")
        }
      >
        <HouseIcon className="size-4 shrink-0 opacity-80" aria-hidden />
        <span>Home</span>
      </Link>
    </div>
  );
}
