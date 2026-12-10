import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Icon, useOnline } from "@cral/ui/v2";
import { useIsAuthenticated } from "../../lib/auth.js";
import { ApiClientError } from "../../lib/api.js";
import { contactError, showSellerContact, type SaleListingDetail, type SellerContact } from "../../lib/sales-api.js";
import { PhoneVerify } from "../subsite/PhoneVerify.js";
import { sellerLine } from "./SaleBlocks.js";
import "./buy.css";

/**
 * "Contact the seller" on `/buy/:id` (owner's call, 2026-12-10): CRAL
 * approved the seller and the car, and the buyer calls the seller
 * directly. Signed in with a verified phone it is one tap; signed out it
 * signs in and comes back; an unverified phone is confirmed in place.
 */
export function ContactSeller({ car }: { car: SaleListingDetail }): JSX.Element {
  const signedIn = useIsAuthenticated();
  const online = useOnline();
  const [contact, setContact] = useState<SellerContact | null>(null);
  const [loading, setLoading] = useState(false);
  const [phoneStep, setPhoneStep] = useState<"add" | "verify" | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  // A ref, not state: two taps in one tick must not both count as a reveal.
  const inFlight = useRef(false);

  async function show(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(null);
    try {
      setContact(await showSellerContact(car.id));
    } catch (e) {
      if (e instanceof ApiClientError && (e.code === "phone_required" || e.code === "phone_verification_required")) {
        setPhoneStep(e.code === "phone_required" ? "add" : "verify");
        return;
      }
      setError(contactError(e));
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }

  return (
    <section className="cral-steps">
      <h2 className="cral-steps__h">Contact the seller</h2>
      {contact ? (
        <SellerContactView contact={contact} />
      ) : (
        <>
          <p className="cral-steps__text">
            {sellerLine(car)}. You can see it in {car.viewing_area}, {car.county}. Call the seller to ask about it and agree when to see
            it.
          </p>
          {!signedIn ? (
            <Link to={`/sign-in?next=${encodeURIComponent(`/buy/${car.id}`)}`} className="cr-btn cr-btn--primary cr-btn--lg cr-btn--block">
              <span className="cr-btn__face">
                <Icon name="phone" size={18} />
                <span className="cr-btn__label">Sign in to see the number</span>
              </span>
            </Link>
          ) : phoneStep ? (
            <div>
              <p className="cral-steps__text" style={{ marginBottom: 12 }}>
                {phoneStep === "add" ? "Add your phone number" : "Confirm your phone number"} to see the seller's.
              </p>
              <PhoneVerify
                startEditing={phoneStep === "add"}
                onVerified={() => {
                  setPhoneStep(null);
                  void show();
                }}
              />
            </div>
          ) : (
            <Button size="lg" block icon="phone" loading={loading} disabled={!online || loading} onClick={() => void show()}>
              Show the seller's number
            </Button>
          )}
          {error && (
            <p className="cral-steps__text" role="alert">
              {error.message} {error.code === "sale_listing_not_found" && <Link to="/buy">See other cars</Link>}
            </p>
          )}
          {signedIn && !online && <p className="cral-steps__text">You're offline. Try again once you're back.</p>}
        </>
      )}
    </section>
  );
}

/** The number itself, or a plain line when the seller has none to show. */
export function SellerContactView({ contact }: { contact: SellerContact }): JSX.Element {
  if (!contact.phone) {
    return (
      <p className="cral-steps__text" role="status">
        {contact.seller_name} hasn't confirmed a phone number yet. Try again later.
      </p>
    );
  }
  return (
    <div className="cral-steps__done" role="status">
      <p className="cral-steps__text">{contact.seller_name}</p>
      <a href={`tel:${contact.phone}`} className="cr-btn cr-btn--primary cr-btn--lg cr-btn--block">
        <span className="cr-btn__face">
          <Icon name="phone" size={18} />
          <span className="cr-btn__label">Call {contact.phone}</span>
        </span>
      </a>
      <p className="cral-steps__text">See the car before you pay anything. CRAL never asks you to pay to hold a car.</p>
    </div>
  );
}
