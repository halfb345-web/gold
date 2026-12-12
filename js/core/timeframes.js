// Timeframe definitions shared by every module.
export const TIMEFRAMES = [
  { id: '1m',  label: '1 Minute',   short: '1M',  ms: 60_000,        binance: '1m',  td: '1min',  weight: 1 },
  { id: '5m',  label: '5 Minutes',  short: '5M',  ms: 300_000,       binance: '5m',  td: '5min',  weight: 1.5 },
  { id: '15m', label: '15 Minutes', short: '15M', ms: 900_000,       binance: '15m', td: '15min', weight: 2 },
  { id: '30m', label: '30 Minutes', short: '30M', ms: 1_800_000,     binance: '30m', td: '30min', weight: 2.5 },
  { id: '1h',  label: '1 Hour',     short: '1H',  ms: 3_600_000,     binance: '1h',  td: '1h',    weight: 3 },
  { id: '4h',  label: '4 Hours',    short: '4H',  ms: 14_400_000,    binance: '4h',  td: '4h',    weight: 4 },
];

export const TF_IDS = TIMEFRAMES.map(t => t.id);
export const tfById = id => TIMEFRAMES.find(t => t.id === id);
