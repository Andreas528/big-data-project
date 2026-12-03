import type { ForecastResponse } from '../api/types';
import { changeOf, sumLevels } from './aggregate';
import { boroughName } from './geo';
import { OFFENSE_LEVELS } from '../api/types';

/** One row per area per day, all offense levels. Opens in Excel or Google Sheets. */
export function forecastToCsv(forecast: ForecastResponse): string {
  const header = [
    'date',
    'precinct',
    'borough',
    ...OFFENSE_LEVELS.map((l) => `${l}_expected`),
    'total_expected',
    ...OFFENSE_LEVELS.map((l) => `${l}_usual`),
    'total_usual',
    'change_percent',
  ];
  const lines = [header.join(',')];
  for (const day of forecast.days) {
    for (const area of day.areas) {
      const expected = sumLevels(area.predicted, OFFENSE_LEVELS);
      const usual = sumLevels(area.usual, OFFENSE_LEVELS);
      const change = changeOf(expected, usual);
      lines.push(
        [
          day.date,
          area.precinct ?? '',
          `"${boroughName(area.borough)}"`,
          ...OFFENSE_LEVELS.map((l) => area.predicted[l].toFixed(2)),
          expected.toFixed(2),
          ...OFFENSE_LEVELS.map((l) => area.usual[l].toFixed(2)),
          usual.toFixed(2),
          change === null ? '' : (change * 100).toFixed(1),
        ].join(','),
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Makes the browser download a text file. */
export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
