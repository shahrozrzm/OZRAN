import { notFound } from "next/navigation";

/** Any unknown path inside a locale renders the localized 404 (with the site layout and providers). */
export default function CatchAll() {
  notFound();
}
