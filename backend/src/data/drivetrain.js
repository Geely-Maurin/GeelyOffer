// Which wheels each trim drives: FWD (voorwielaandrijving), RWD (achterwielaandrijving) or
// AWD (vierwielaandrijving). Stored per trim in vehicles.drivetrain and editable in
// Beheer → Voertuigen, so a later AWD trim (e.g. a Starray EM-i AWD) only needs its own
// row with AWD picked. Mirrored in frontend/src/utils/constants.js.
export const DRIVETRAINS = ['FWD', 'RWD', 'AWD'];

// Drive of the trims from the official price lists, used to fill in rows that have none
// yet (databases from before this column existed, and newly seeded trims).
export function defaultDrivetrain(name, model) {
  switch (name) {
    case 'Geely E5':
      return 'FWD';
    case 'Starray EM-i':
      return String(model).trim().toUpperCase() === 'ULTRA' ? 'AWD' : 'FWD';
    case 'Geely E2':
      return 'RWD';
    case 'Monjaro EM-i':
      return ['PRO+', 'ULTRA'].includes(String(model).trim().toUpperCase()) ? 'AWD' : 'FWD';
    default:
      return null;
  }
}

// Spelled-out drive for the offer's technical-specs page.
export const DRIVETRAIN_LABELS = {
  nl: { FWD: 'Voorwielaandrijving', RWD: 'Achterwielaandrijving', AWD: 'Vierwielaandrijving (AWD)' },
  fr: { FWD: 'Traction avant', RWD: 'Propulsion', AWD: 'Transmission intégrale (AWD)' },
};
