# Correlation between weather and crime

Results of `analyze_correlation.py`, run once on the cluster on 16 December 2026.

## Summary

**There is a real but modest link between weather and crime. Temperature is the clearest part of it.**

- **Temperature:** days that are warmer than normal tend to have more crime (daily adjusted Pearson 0.304, Spearman 0.285). On its own, temperature accounts for about 9% of the remaining day-to-day variation (0.304²).
- **Precipitation:** wetter days tend to have less crime (-0.201 / -0.218), about 4% of the remaining variation.
- **Wind:** weakly negative and less certain. For wind speed, Pearson (-0.197) is about twice Spearman (-0.100), so a few very windy days may drive it.
- **Humidity and visibility:** too weak to draw conclusions from.
- **Hourly vs. daily:** the hourly correlations are much weaker, probably because hourly counts are small and noisy.
- **Why we adjusted:** many of the raw hourly correlations came from time of day and season. Humidity drops from -0.259 to -0.057, visibility from 0.257 to 0.050, and wind speed changes sign, from 0.160 to -0.039.

Use the **daily adjusted** rows as the main result.

## Results

Correlation with the number of crimes per borough:

| Data | Method | Rows | Temperature | Humidity | Precipitation | Wind speed | Wind gusts | Visibility |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Hourly raw | Pearson | 32635 | 0.199 | -0.259 | -0.018 | 0.160 | 0.025 | 0.257 |
| Hourly raw | Spearman | 32635 | 0.214 | -0.264 | -0.040 | 0.192 | 0.060 | 0.259 |
| Hourly adjusted | Pearson | 32635 | 0.103 | -0.057 | -0.029 | -0.039 | -0.053 | 0.050 |
| Hourly adjusted | Spearman | 32635 | 0.092 | -0.051 | -0.081 | -0.031 | -0.041 | 0.045 |
| Daily raw | Pearson | 1360 | 0.343 | -0.137 | -0.198 | -0.214 | -0.250 | 0.144 |
| Daily raw | Spearman | 1360 | 0.291 | -0.100 | -0.167 | -0.047 | -0.125 | 0.118 |
| **Daily adjusted** | Pearson | 1360 | **0.304** | -0.123 | **-0.201** | -0.197 | -0.197 | 0.120 |
| **Daily adjusted** | Spearman | 1360 | **0.285** | -0.098 | **-0.218** | -0.100 | -0.132 | 0.101 |

## How to read the table

- **Values** go from -1 to 1. 0 means no correlation, and a negative value means less crime when the weather value is higher.
- **Raw:** only the difference in size between the boroughs is removed.
- **Adjusted:** each value is compared with the average for the same borough, month and weekday, plus hour of day for the hourly data.
- **Pearson** measures straight-line relationships. **Spearman** uses ranks, so extreme days affect it less.

## Data

- Crime and historical weather from HDFS, 1 January to 29 September 2026: 272 days and five boroughs.
- Hours without any crimes count as 0. Crimes with an unknown borough are left out.
- The warmest hour is 14:00 on average, as expected for New York, so the weather and crime timestamps appear to be in the same timezone.

## Limitations

- This shows correlation, not causation.
- The boroughs have nearly the same weather, so the daily rows represent about 272 independent days at most, not 1360. Daily values within roughly ±0.13 could be chance.
- The weather measures overlap (rainy days are also humid, for example), so their percentages can't be added together.
- Holidays are not accounted for, and October to December is not covered.
