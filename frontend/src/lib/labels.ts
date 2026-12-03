import { OFFENSE_LEVELS, type OffenseLevel } from '../api/types';

export const LEVEL_LABELS: Record<OffenseLevel, string> = {
  felony: 'Felonies',
  misdemeanor: 'Misdemeanors',
  violation: 'Violations',
};

/** "All offenses", "Felonies and violations", "Felonies only" */
export function levelsLabel(levels: readonly OffenseLevel[]): string {
  if (levels.length === OFFENSE_LEVELS.length) return 'All offenses';
  if (levels.length === 1) return `${LEVEL_LABELS[levels[0]]} only`;
  return `${LEVEL_LABELS[levels[0]]} and ${LEVEL_LABELS[levels[1]].toLowerCase()}`;
}
