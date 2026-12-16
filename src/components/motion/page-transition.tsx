"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * Soft enter animation between pages. It runs only on client-side navigations: the first page
 * a visitor loads paints immediately (no delayed Largest Contentful Paint). CSS decides how it
 * moves (`.page-enter` in globals.css): fade + small rise in "full", fade only in "subtle",
 * nothing when animations are off or the OS asks for reduced motion.
 */
let mountedOnce = false; // set after the first page has mounted in this tab (effects never run on the server)

function Enter({ children }: { children: React.ReactNode }) {
  const [animate] = useState(() => mountedOnce);
  useEffect(() => { mountedOnce = true; }, []);
  return (
    <div data-page-transition={animate ? "enter" : "none"} className={animate ? "page-enter" : undefined}>
      {children}
    </div>
  );
}

export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return <Enter key={pathname}>{children}</Enter>;
}
