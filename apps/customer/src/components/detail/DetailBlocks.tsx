import { Link } from "react-router-dom";
import { Icon } from "@cral/ui/v2";
import type { CatalogOwner } from "../../lib/catalog-api.js";
import { whatsappShareHref, type DetailFact } from "../../lib/listing-detail.js";

/**
 * The blocks of a hire listing's detail page (Phase 7 C2), from the
 * approved R5 preview's Car detail screen (`packages/ui/preview/screens/
 * CarDetail.tsx`). Each one renders nothing when it has nothing real to
 * show: no placeholder row, no "not given", no empty heading.
 */

/** The preview's facts grid, plus its shield row when the listing passed Ops review. */
export function DetailFacts({ facts, reviewed }: { facts: DetailFact[]; reviewed: boolean }): JSX.Element | null {
  if (facts.length === 0 && !reviewed) return null;
  return (
    <ul className="cral-facts">
      {facts.map((f) => (
        <li key={f.key}>
          <Icon name={f.icon} size={18} />
          {f.text}
        </li>
      ))}
      {reviewed && (
        <li>
          <Icon name="shield" size={18} />
          Listing reviewed by CRAL
        </li>
      )}
    </ul>
  );
}

/** The preview's "Share on WhatsApp": the listing's canonical URL, never the address bar. */
export function ShareOnWhatsApp({ title, url }: { title: string; url: string }): JSX.Element {
  return (
    <a className="cr-btn cr-btn--secondary cr-btn--md cral-detail__share" href={whatsappShareHref(title, url)} target="_blank" rel="noreferrer">
      <span className="cr-btn__face">
        <Icon name="whatsapp" size={18} />
        <span className="cr-btn__label">Share on WhatsApp</span>
      </span>
    </a>
  );
}

/**
 * The papers a CRAL reviewer cleared, by name. Not in the preview (built
 * from v2 parts, flagged in the PR): it carries the old page's "What CRAL
 * checked" facts, cleared ones only, with one link to what a check covers.
 */
export function CheckedPapers({ labels }: { labels: string[] }): JSX.Element | null {
  if (labels.length === 0) return null;
  return (
    <section className="cral-detail__block" aria-labelledby="checked-h">
      <h2 id="checked-h" className="cr-overline">
        Checked by CRAL
      </h2>
      <ul className="cral-detail__papers">
        {labels.map((l) => (
          <li key={l}>
            <Icon name="check" size={18} />
            {l}
          </li>
        ))}
      </ul>
      <Link to="/how-we-protect-you" className="cral-detail__link">
        What we check
      </Link>
    </section>
  );
}

/**
 * The preview's "Listed by": the owner's name and the year they joined.
 * No score: the spec allows ratings only with real volume, and no volume
 * has been set (C2, plan "Fable plan review").
 */
export function ListedBy({ owner }: { owner: Pick<CatalogOwner, "display_name" | "since"> }): JSX.Element {
  const year = new Date(owner.since).getUTCFullYear();
  return (
    <section className="cral-detail__block cral-detail__owner" aria-labelledby="owner-h">
      <h2 id="owner-h" className="cr-overline">
        Listed by
      </h2>
      <p className="cral-detail__owner-name">{owner.display_name}</p>
      {Number.isFinite(year) && <p className="cr-muted">On CRAL since {year}</p>}
    </section>
  );
}
