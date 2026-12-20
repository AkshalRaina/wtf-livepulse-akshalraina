// Display formatters.

// ₹ in Indian grouping, no decimals: ₹4,07,416
export const rupees = (n) =>
  `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

// Time of day: 14:05:32
export const clock = (ts) =>
  new Date(ts).toLocaleTimeString('en-IN', { hour12: false });

// Date and time: 20 Dec, 14:05
export const dateTime = (ts) =>
  new Date(ts).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });

// Whole days since a timestamp
export const daysAgo = (ts) => Math.floor((Date.now() - new Date(ts)) / 86400000);

// Occupancy colour (M03): under 60% green, 60-85% yellow, over 85% red
export const occupancyColor = (pct) => (pct > 85 ? 'red' : pct >= 60 ? 'yellow' : 'green');

// "WTF Gyms — Bandra West" -> "Bandra West"
export const shortName = (name = '') => name.replace(/^WTF Gyms — /, '');

// Readable anomaly type: "capacity_breach" -> "Capacity breach"
export const anomalyLabel = (type = '') =>
  type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ');
