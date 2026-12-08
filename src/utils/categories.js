// Category list shared across the whole app.
// The backend (/api/categories) is the source of truth; these defaults are
// only rendered for the first paint (or when the API is unreachable) and must
// mirror the live store list, otherwise stale categories flash in the UI.

export const DEFAULT_CATEGORIES = [
  { name: "Haircare", label: "Hair Care", emoji: "🧴", color: "#FFF1D8" },
  { name: "Skincare", emoji: "✨", color: "#E4F3FF" },
  { name: "Makeup", emoji: "💄", color: "#FFE4EC" },
  { name: "Fragrance", emoji: "🌸", color: "#EEE9FF" },
  { name: "Bath & Body", emoji: "🫧", color: "#E2F8F0" },
  { name: "Home and daily use", emoji: "🏠", color: "#F1F5F0" },
];

const STORAGE_KEY = "dealroot_categories";

export function getStoredCategories() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (raw) {
      const parsed = JSON.parse(raw);

      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted storage
  }

  return DEFAULT_CATEGORIES;
}

export function saveStoredCategories(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}