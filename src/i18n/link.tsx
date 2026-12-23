"use client";
import { useState } from "react";
import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

const { Link: IntlLink } = createNavigation(routing);

type Props = React.ComponentProps<typeof IntlLink>;

/**
 * Locale-aware link. next/link preloads every link on the screen, up to 35 server requests for one page view here, and
 * each one uses the Worker's CPU allowance (BUG-002). This link preloads on hover, touch or focus instead.
 */
export function Link({ prefetch, onPointerEnter, onTouchStart, onFocus, ...props }: Props) {
  const [interest, setInterest] = useState(false);
  return (
    <IntlLink
      {...props}
      prefetch={prefetch ?? (interest ? undefined : false)}
      onPointerEnter={(e) => { setInterest(true); onPointerEnter?.(e); }}
      onTouchStart={(e) => { setInterest(true); onTouchStart?.(e); }}
      onFocus={(e) => { setInterest(true); onFocus?.(e); }}
    />
  );
}
