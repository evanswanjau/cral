import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, Field, Icon, OfflineState, Select, Skeleton, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { COUNTIES } from "../../lib/kenya.js";
import { carName, createPartsRequest, listCars } from "../../lib/garage-api.js";
import { useLaunch } from "../../lib/launch.js";
import { TextArea } from "../../components/garage/TextArea.js";
import { YourRequests } from "../../components/garage/YourGarageRequests.js";
import "../../components/account/account.css";
import "../../components/garage/garage.css";

/**
 * `/my-parts`: ask parts dealers for a part, and the customer's parts
 * requests (Phase 5 PT1, docs/decisions/parts.md), on v2 in Phase 7 C7a.
 * Signed in only, from the account menu and the public `/parts` landing.
 * Never behind the launch switch (R2): while parts is off the list stays
 * and the request form goes.
 *
 * A part is quoted against the car's chassis number, so only cars in My
 * cars that carry one can be picked. The request page and the order page
 * are the garage ones, which read a parts request in its own words. Not
 * from a canvas file.
 */
export function MyParts(): JSX.Element {
  usePageTitle("My parts");
  const partsOpen = useLaunch().services.parts;
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const cars = useQuery({ queryKey: ["my-cars"], queryFn: listCars, enabled: partsOpen });
  const all = cars.data?.data ?? [];
  const withChassis = all.filter((c) => c.chassis_number);
  const withoutChassis = all.length - withChassis.length;

  const [carId, setCarId] = useState("");
  const [partName, setPartName] = useState("");
  const [county, setCounty] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!carId && withChassis[0]) setCarId(withChassis[0].id);
  }, [withChassis.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    setError(null);
    if (!carId) return setError("Pick the car the part is for.");
    if (partName.trim().length < 3) return setError("Name the part, like front brake pads.");
    if (!county) return setError("Pick your county.");
    if (description.trim().length < 10) return setError("Say a little more: which side, any part number, what's wrong.");
    if (address.trim().length < 5) return setError("Enter where the part should be delivered.");
    inFlight.current = true;
    setSending(true);
    try {
      const created = await createPartsRequest({
        car_id: carId,
        part_name: partName.trim(),
        county,
        description: description.trim(),
        delivery_address: address.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ["garage-requests"] });
      navigate(`/garage/requests/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Couldn't send that. Try again.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  let form: JSX.Element | null = null;
  if (partsOpen) {
    if (cars.isPending && cars.fetchStatus === "paused") {
      form = <OfflineState onRetry={() => void cars.refetch()} />;
    } else if (cars.isPending) {
      form = <Skeleton h={320} r={16} />;
    } else if (cars.isError) {
      form = online ? <ErrorState title="Couldn't load your cars" onRetry={() => void cars.refetch()} /> : <OfflineState onRetry={() => void cars.refetch()} />;
    } else if (withChassis.length === 0) {
      form = (
        <p className="cral-acct__note">
          <Icon name="car" size={18} />
          <span>
            A part is quoted against the chassis number on your logbook. {withoutChassis > 0 ? "None of your cars has one yet." : "Add your car first."}{" "}
            <Link to="/my-cars">Go to My cars</Link>
          </span>
        </p>
      );
    } else {
      form = (
        <form onSubmit={(e) => void onSubmit(e)} className="cral-gar-form" noValidate>
          <h2 className="cral-gar-form__h">Ask for a part</h2>
          <Select
            label="Your car"
            value={carId}
            onChange={(e) => setCarId(e.target.value)}
            options={withChassis.map((c) => ({ value: c.id, label: `${carName(c)} · ${c.plate}` }))}
            hint={withoutChassis > 0 ? "Cars without a chassis number aren't listed. Add it in My cars." : undefined}
          />
          <div className="cral-gar-grid">
            <Field label="The part" value={partName} maxLength={120} onChange={(e) => setPartName(e.target.value)} placeholder="Front brake pads" />
            <Select
              label="County"
              icon="pin"
              value={county}
              onChange={(e) => setCounty(e.target.value)}
              options={[{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))]}
            />
          </div>
          <TextArea
            label="Details"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Both sides. The old pads are worn to the metal."
          />
          <TextArea
            label="Delivery address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Street, building and how to find it"
          />
          {error && (
            <p className="cral-acct__error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" block loading={sending} disabled={sending || !online}>
            Ask dealers for a price
          </Button>
          {!online && <p className="cral-gar-form__foot">You're offline. Send it once you're back.</p>}
          <p className="cral-gar-form__foot">Asking is free. A dealer that delivers adds the delivery price to its quote.</p>
        </form>
      );
    }
  }

  return (
    <div className="cral-acct">
      <div>
        <h1 className="cr-title cral-acct__h">My parts</h1>
        {partsOpen && (
          <p className="cral-acct__lede">
            Up to 5 parts dealers CRAL has checked in your county quote against your chassis number. You pay CRAL, and the dealer is paid only after you
            confirm it's the right part.
          </p>
        )}
      </div>
      {form}
      <YourRequests kind="part" heading="Your parts requests" empty={<EmptyState title="No part requests yet" />} />
    </div>
  );
}
