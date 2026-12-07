import { Link } from "react-router-dom";
import "../vehicles/vehicles.css";

/** An overdue sale fee hides every car for sale and stops new listings (car-sales.md "The unpaid lock"). */
export function OverdueLine(): JSX.Element {
  return (
    <div className="m-vh__alert" role="alert">
      <span>A sale fee is overdue. Until it's paid your cars for sale are hidden from buyers and you can't list another.</span>
      <Link to="/sales/fees" className="cr-btn cr-btn--secondary cr-btn--sm">
        <span className="cr-btn__face">
          <span className="cr-btn__label">Pay it</span>
        </span>
      </Link>
    </div>
  );
}
