"use client";
import { useState } from "react";
import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";
import { waitsForIntent } from "./link-intent";

const { Link: IntlLink, usePathname } = createNavigation(routing);

type Props = React.ComponentProps<typeof IntlLink>;

/** Locale-aware link. Preloads like next/link, except where `waitsForIntent`: there on hover, touch or focus. */
export function Link({ prefetch, onPointerEnter, onTouchStart, onFocus, ...props }: Props) {
  const from = usePathname();
  const [interest, setInterest] = useState(false);
  const href = typeof props.href === "string" ? props.href : props.href.pathname ?? "";
  const wait = prefetch === undefined && !interest && waitsForIntent(href, from);
  return (
    <IntlLink
      {...props}
      prefetch={wait ? false : prefetch}
      onPointerEnter={(e) => { setInterest(true); onPointerEnter?.(e); }}
      onTouchStart={(e) => { setInterest(true); onTouchStart?.(e); }}
      onFocus={(e) => { setInterest(true); onFocus?.(e); }}
    />
  );
}
