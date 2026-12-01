import type { Knex } from "knex";
import { ulid } from "ulid";

/**
 * The starting part categories and make/model list (Phase 5 PT3), approved
 * by the owner on 2026-12-01 as proposed in the PT3 session. Ops edits
 * them afterwards in Settings -> Parts catalogue; this migration only
 * fills an empty list (it skips a table that already has rows, so a
 * database where Ops started by hand keeps its own).
 *
 * `used_allowed: false` (marked `!` below) on consumables and
 * safety-critical parts. Used tyres stay allowed until the owner decides
 * (whether KEBS restricts part-worn tyres was not confirmed).
 *
 * Existing My cars rows whose text matches one make and one of its models
 * exactly (ignoring case) are linked; the rest are asked once to pick.
 */

type Leaf = string; // "!" prefix = no used parts
const CATEGORIES: [string, Leaf[]][] = [
  ["Service parts", ["!Oil filters", "!Air filters", "!Fuel filters", "!Cabin filters", "!Spark plugs", "!Oils and fluids", "!Wiper blades"]],
  ["Engine", ["Belts and chains", "!Gaskets and seals", "Pistons and rings", "Engine mounts", "Cylinder heads", "Complete engines"]],
  ["Cooling", ["Radiators", "Water pumps", "Thermostats", "Hoses", "Fans"]],
  ["Fuel system", ["Fuel pumps", "Injectors", "Throttle bodies"]],
  ["Brakes", ["!Brake pads", "Discs", "Shoes and drums", "Calipers", "!Brake hoses"]],
  [
    "Suspension and steering",
    ["Shock absorbers", "Springs", "Control arms and bushes", "Ball joints", "Tie rod ends", "Steering racks and pumps", "Wheel bearings and hubs"],
  ],
  ["Transmission", ["!Clutch kits", "Gearboxes", "Gearbox parts", "CV joints and shafts", "Differentials"]],
  ["Electrical", ["Batteries", "Alternators", "Starter motors", "Ignition coils", "Sensors", "Switches and relays", "ECUs"]],
  ["Lighting", ["Headlights", "Tail lights", "Fog lights", "Bulbs", "Indicators"]],
  ["Body", ["Bumpers", "Mirrors", "Doors", "Fenders and panels", "Bonnets and boot lids", "Grilles", "Windscreens and glass"]],
  ["Interior", ["Seats", "Dashboard parts", "Door handles and locks", "Mats and covers"]],
  ["Exhaust", ["Silencers", "Exhaust pipes", "Catalytic converters"]],
  ["AC", ["Compressors", "Condensers"]],
  ["Wheels and tyres", ["Tyres", "Rims", "Wheel nuts"]],
  ["Safety", ["!Airbags", "!Seat belts"]],
];

const MAKES: [string, string[]][] = [
  [
    "Toyota",
    [
      "Corolla", "Fielder", "Axio", "Premio", "Allion", "Vitz", "Belta", "Passo", "IST", "Probox", "Succeed", "Noah", "Voxy",
      "Sienta", "Wish", "Isis", "Spade", "Harrier", "RAV4", "Vanguard", "Rush", "Land Cruiser Prado", "Land Cruiser", "Hilux",
      "Hiace", "Mark X", "Crown", "Camry", "Auris",
    ],
  ],
  ["Nissan", ["Note", "March", "Tiida", "Sylphy", "Bluebird", "Wingroad", "AD Van", "X-Trail", "Dualis", "Juke", "Serena", "Caravan", "Navara"]],
  ["Subaru", ["Impreza", "Forester", "Legacy", "Outback", "XV"]],
  ["Mazda", ["Demio", "Axela", "Atenza", "Premacy", "Verisa", "CX-5", "BT-50"]],
  ["Mitsubishi", ["Lancer", "RVR", "Outlander", "Pajero", "L200", "Canter"]],
  ["Honda", ["Fit", "Insight", "Stream", "Airwave", "Civic", "Vezel", "CR-V"]],
  ["Suzuki", ["Alto", "Swift", "Every", "Jimny", "Escudo", "Vitara"]],
  ["Isuzu", ["D-Max", "MU-X", "NPR", "NQR", "FRR", "FVZ"]],
  ["Volkswagen", ["Polo", "Golf", "Passat", "Tiguan", "Touareg"]],
  ["Mercedes-Benz", ["C-Class", "E-Class", "ML/GLE", "Actros"]],
  ["BMW", ["3 Series", "5 Series", "X3", "X5"]],
  ["Land Rover", ["Freelander", "Discovery", "Defender", "Range Rover", "Range Rover Sport", "Evoque"]],
  ["Lexus", ["RX", "LX"]],
  ["Hyundai", ["Tucson", "Santa Fe", "ix35"]],
  ["Kia", ["Sportage", "Sorento"]],
  ["Ford", ["Ranger", "Everest"]],
  ["Audi", ["A4", "Q5", "Q7"]],
  ["Peugeot", ["3008", "508"]],
  ["Hino", ["300", "500"]],
  ["UD", ["Quon"]],
  ["Scania", ["P-series", "G-series"]],
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function up(knex: Knex): Promise<void> {
  const hasCategories = await knex("part_categories").first("id");
  if (!hasCategories) {
    const used = new Set<string>();
    const slugFor = (name: string, parentSlug: string | null) => {
      let s = slugify(name);
      if (used.has(s) && parentSlug) s = `${parentSlug}-${s}`;
      used.add(s);
      return s;
    };
    for (const [i, [top, leaves]] of CATEGORIES.entries()) {
      const topId = `pct_${ulid()}`;
      const topSlug = slugFor(top, null);
      await knex("part_categories").insert({ id: topId, parent_id: null, name: top, slug: topSlug, sort_order: (i + 1) * 10 });
      await knex("part_categories").insert(
        leaves.map((raw, j) => {
          const name = raw.replace(/^!/, "");
          return {
            id: `pct_${ulid()}`,
            parent_id: topId,
            name,
            slug: slugFor(name, topSlug),
            used_allowed: !raw.startsWith("!"),
            sort_order: (j + 1) * 10,
          };
        }),
      );
    }
  }

  const hasMakes = await knex("vehicle_makes").first("id");
  if (!hasMakes) {
    for (const [make, models] of MAKES) {
      const makeId = `vmk_${ulid()}`;
      await knex("vehicle_makes").insert({ id: makeId, name: make });
      await knex("vehicle_models").insert(models.map((name) => ({ id: `vmd_${ulid()}`, make_id: makeId, name })));
    }
  }

  await knex.raw(`
    UPDATE customer_cars c
    SET make_id = m.make_id, model_id = m.model_id, make = m.make_name, model = m.model_name, updated_at = now()
    FROM (
      SELECT mk.id AS make_id, vm.id AS model_id, mk.name AS make_name, vm.name AS model_name
      FROM vehicle_models vm JOIN vehicle_makes mk ON mk.id = vm.make_id
      WHERE mk.status = 'active' AND vm.status = 'active'
    ) m
    WHERE c.model_id IS NULL
      AND lower(trim(c.make)) = lower(m.make_name)
      AND lower(trim(c.model)) = lower(m.model_name)
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex("customer_cars").update({ make_id: null, model_id: null });
  await knex("vehicle_models").delete();
  await knex("vehicle_makes").delete();
  await knex("part_categories").whereNotNull("parent_id").delete();
  await knex("part_categories").delete();
}
