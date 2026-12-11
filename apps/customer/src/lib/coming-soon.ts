import type { IconName } from "@cral/ui/v2";
import type { LaunchKey, LaunchServices } from "./launch.js";

/**
 * Home's one quiet "Coming soon" row (Phase 7 C1, spec 5.1): the services
 * the launch switch (R2) has off. Each opens a sheet with Notify me (R3);
 * none carries a link, so nothing coming soon is reachable from Home. A
 * service that is on leaves the row (it is a masthead tab then); with all
 * three on, the row is not drawn.
 *
 * Labels and icons from the approved preview. Its lines said "checked";
 * that word waits until the service is live and the checking is real.
 */

export interface ComingSoonItem {
  key: LaunchKey;
  label: string;
  icon: IconName;
  line: string;
}

const ITEMS: ComingSoonItem[] = [
  { key: "garage", label: "Garage", icon: "wrench", line: "Book a garage, price agreed first." },
  { key: "parts", label: "Parts", icon: "box", line: "The right part for your car." },
  { key: "towing", label: "Towing", icon: "tow", line: "A tow when you need one." },
];

export function comingSoonRow(launch: LaunchServices): ComingSoonItem[] {
  return ITEMS.filter((item) => !launch[item.key]);
}
