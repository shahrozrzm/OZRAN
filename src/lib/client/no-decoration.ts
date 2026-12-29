const Nothing = () => null;
/** For `dynamic(() => import(…).catch(noDecoration))`: shows nothing when a decoration's file cannot be downloaded. See `partMissing`. */
export const noDecoration = () => Nothing;
