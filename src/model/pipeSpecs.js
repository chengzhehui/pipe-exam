export const IDF_COORD_UNITS_PER_MM = 100

export const PIPE_OUTER_DIAMETER_BY_DN = new Map([
  [6, 10.3],
  [8, 13.7],
  [10, 17.1],
  [15, 21.34],
  [20, 26.67],
  [25, 33.4],
  [32, 42.2],
  [40, 48.26],
  [50, 60.33],
  [65, 73.0],
  [80, 88.9],
  [90, 101.6],
  [100, 114.3],
  [125, 141.3],
  [150, 168.3],
  [200, 219.1],
  [250, 273.0],
  [300, 323.8],
  [350, 355.6],
  [400, 406.4],
  [450, 457.0],
  [500, 508.0],
  [550, 559.0],
  [600, 610.0],
  [650, 660.0],
  [700, 711.0],
  [750, 762.0],
  [800, 813.0],
  [850, 864.0],
  [900, 914.0],
  [950, 965.0],
  [1000, 1016.0],
  [1050, 1066.8],
  [1100, 1117.6],
  [1150, 1168.4],
  [1200, 1219.2],
  [1300, 1320.8],
  [1400, 1422.4],
  [1500, 1524.0],
  [1600, 1625.6],
  [1700, 1727.2],
  [1800, 1828.8],
  [1900, 1930.4],
  [2000, 2032.0],
])

export function normalizeDn(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0
  }
  return Math.round(numeric)
}

export function getOuterDiameterMm(dn) {
  const normalized = normalizeDn(dn)
  if (!normalized) {
    return 0
  }
  if (normalized > 2000) {
    return normalized + 20
  }
  return PIPE_OUTER_DIAMETER_BY_DN.get(normalized) || normalized
}

export function getOuterRadiusInIdfUnits(dn) {
  const outerDiameterMm = getOuterDiameterMm(dn)
  return outerDiameterMm > 0 ? (outerDiameterMm * IDF_COORD_UNITS_PER_MM) / 2 : 0
}

export function getRenderRadiusFromDn(dn, sceneScale, fallbackRadius = 0.08) {
  const radiusInIdfUnits = getOuterRadiusInIdfUnits(dn)
  if (radiusInIdfUnits <= 0) {
    return fallbackRadius
  }
  return Math.max(radiusInIdfUnits * sceneScale, fallbackRadius * 0.12)
}
