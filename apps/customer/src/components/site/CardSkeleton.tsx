import { Skeleton } from "@cral/ui/v2";

/** A v2 listing card's shape while it loads (Phase 7 C1; the preview's `CardSkeletons`). */
export function CardSkeleton(): JSX.Element {
  return (
    <div className="cral-card-skel" aria-hidden="true">
      <Skeleton h={0} r={12} style={{ aspectRatio: "4 / 3", height: "auto" }} />
      <Skeleton w="70%" h={16} />
      <Skeleton w="45%" h={14} />
      <Skeleton w="30%" h={16} />
    </div>
  );
}
