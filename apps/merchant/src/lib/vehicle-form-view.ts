import type { MachineType, TruckType, VehicleType } from "./vehicle-categories.js";

/**
 * The vehicle form's pure rules (Phase 7 M10a2): what the logbook fields
 * hold and how they become the API's payload. Moved unchanged from
 * `components/vehicle/ClassFields.tsx` and
 * `components/vehicle/VehicleDetailsFields.tsx`, which re-export every
 * name, so onboarding's Vehicles step, Add a vehicle and the logbook
 * sheet import what they did before. The input sanitisers below are the
 * inline `onChange` rules those fields had, named so they are tested.
 */

// ---------------------------------------------------------------- from ClassFields.tsx

export type RegistrationKind = "plate" | "serial";

/** Seats are asked for a sedan, SUV or van; trucks and machines aren't picked by them. */
export function asksSeats(type: VehicleType): boolean {
  return type === "sedan" || type === "suv" || type === "van";
}

/** Seats typed as text -> a usable number, or null. 1 to 70, the API's range. */
export function seatsFromText(text: string): number | null {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= 70 ? n : null;
}

/** True when this is a machine and its type is still missing (the API refuses it at submission). */
export function machineTypeMissing(type: VehicleType, machineType: string): boolean {
  return type === "machinery" && !machineType;
}

/**
 * Kenyan plates are 3 letters + 3 digits + 1 letter (KDL 442N). Space is
 * inserted after the first three characters as the merchant types.
 */
export function formatPlate(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
  return clean.length > 3 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
}

/** A machine's serial number: uppercased, letters, digits and dashes, 20 at most (the column's size). */
export function formatSerial(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);
}

// ---------------------------------------------------------------- from VehicleDetailsFields.tsx

export type Transmission = "Automatic" | "Manual";
export type Fuel = "Petrol" | "Diesel" | "Hybrid" | "Electric";

export const TRANSMISSIONS: Transmission[] = ["Automatic", "Manual"];
export const FUELS: Fuel[] = ["Petrol", "Diesel", "Hybrid", "Electric"];

export interface VehicleDetailsValue {
  type: VehicleType;
  make: string;
  model: string;
  year: string;
  registration: string;
  transmission: Transmission;
  fuel: Fuel;
  colour: string;
  /** Truck-only (PR T1). "" until picked. */
  truck_type: TruckType | "";
  /** Truck-only, in tonnes as typed ("4", "1.5"); sent to the API as kg. */
  payload_t: string;
  /** Machinery-only (PR H1). "" until picked. */
  machine_type: MachineType | "";
  /** "serial": a machine with no plate, `registration` is its serial number. */
  registration_kind: RegistrationKind;
  /** Seats as typed; asked for sedan / SUV / van only. */
  seats: string;
}

/** Kilograms from what the merchant typed in tonnes, or null if it isn't a usable number. */
export function payloadKgFromTonnes(t: string): number | null {
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return null;
  return Math.round(n * 1000);
}

/** The inverse, for prefilling the form from a stored row. */
export function tonnesFromKg(kg: number | null | undefined): string {
  return kg ? String(kg / 1000) : "";
}

/** True when this is a truck and its type or capacity is still missing. */
export function truckDetailsMissing(value: VehicleDetailsValue): boolean {
  return value.type === "truck" && (!value.truck_type || payloadKgFromTonnes(value.payload_t) === null);
}

/** True when a machine has no type yet, or a car's seats aren't a usable number. */
export function classDetailsMissing(value: VehicleDetailsValue): boolean {
  return machineTypeMissing(value.type, value.machine_type) || (asksSeats(value.type) && seatsFromText(value.seats) === null);
}

/** The machine + seats fields as the API takes them. Seats are only sent for a car or van. */
export function classPayload(value: VehicleDetailsValue): {
  machine_type: string | null;
  registration_kind: RegistrationKind;
  seats?: number;
} {
  const machine = value.type === "machinery";
  const seats = asksSeats(value.type) ? seatsFromText(value.seats) : null;
  return {
    machine_type: machine ? value.machine_type || null : null,
    registration_kind: machine ? value.registration_kind : "plate",
    ...(seats !== null ? { seats } : {}),
  };
}

/** The truck fields as the API takes them - null for anything that isn't a truck. */
export function truckPayload(value: VehicleDetailsValue): { truck_type: string | null; payload_kg: number | null } {
  if (value.type !== "truck") return { truck_type: null, payload_kg: null };
  return { truck_type: value.truck_type || null, payload_kg: payloadKgFromTonnes(value.payload_t) };
}

export const EMPTY_VEHICLE_DETAILS: VehicleDetailsValue = {
  type: "sedan",
  make: "",
  model: "",
  year: "",
  registration: "",
  transmission: "Automatic",
  fuel: "Petrol",
  colour: "",
  truck_type: "",
  payload_t: "",
  machine_type: "",
  registration_kind: "plate",
  seats: "5",
};

// ---------------------------------------------------------------- input sanitisers (the fields' inline rules, named)

/** Seats: digits only, two at most (was `replace(/\D/g, "").slice(0, 2)` in SeatsField). */
export function seatsText(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 2);
}

/** Tonnes: digits and dots, five characters at most (was inline in VehicleDetailsFields). */
export function tonnesText(raw: string): string {
  return raw.replace(/[^\d.]/g, "").slice(0, 5);
}

/** Year: digits only, four at most (was inline in VehicleDetailsFields). */
export function vehicleYearText(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 4);
}

/**
 * The registration as typed, formatted for its kind: a plate is spaced
 * and upper-cased, a machine's serial number upper-cased (was inline in
 * RegistrationField).
 */
export function registrationText(raw: string, serial: boolean): { registration: string; registrationKind: RegistrationKind } {
  return {
    registration: serial ? formatSerial(raw) : formatPlate(raw),
    registrationKind: serial ? "serial" : "plate",
  };
}
