import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Platform, useColorScheme } from "react-native";

export type ThemePreference = "system" | "light" | "dark";

const themePreferenceStorageKey = "showpilot-mobile-theme";
const themePreferenceListeners = new Set<() => void>();
let nativeThemePreference: ThemePreference = "system";
let nativeThemePreferenceHydration: Promise<void> | null = null;

export interface AppColors {
  stage: string;
  stageRaised: string;
  panel: string;
  panelStrong: string;
  /** Active navigation fill: neutral, so yellow stays the one primary action per screen. */
  surfaceActive: string;
  border: string;
  borderSoft: string;
  text: string;
  textMuted: string;
  textFaint: string;
  amber: string;
  amberPressed: string;
  amberText: string;
  /** Live rundown row and the Now label, matching the web rundown. */
  fire: string;
  fireText: string;
  amberSoft: string;
  amberBorder: string;
  amberStrongBorder: string;
  green: string;
  greenSoft: string;
  greenBorder: string;
  red: string;
  redSoft: string;
  redBorder: string;
  redStrongBorder: string;
  warn: string;
  warnSoft: string;
  blue: string;
  black: string;
  white: string;
  overlay: string;
}

const darkColors: AppColors = {
  // Values from the Doop mobile redesign (canvas aneicgaHqk, Shell handoff spec).
  stage: "#0B0B0C",
  stageRaised: "#131315",
  panel: "#1A1A1D",
  panelStrong: "#202024",
  surfaceActive: "#26262B",
  border: "#2C2C31",
  borderSoft: "#222226",
  text: "#F4F4F5",
  textMuted: "#A8A8B3",
  textFaint: "#85858F",
  amber: "#FFC21A",
  amberPressed: "#E6AC00",
  amberText: "#FFC21A",
  fire: "#FFC107",
  fireText: "#FFCA28",
  amberSoft: "rgba(255, 194, 26, 0.12)",
  amberBorder: "rgba(255, 194, 26, 0.30)",
  amberStrongBorder: "rgba(255, 194, 26, 0.55)",
  green: "#3ECF8E",
  greenSoft: "rgba(62, 207, 142, 0.10)",
  greenBorder: "rgba(62, 207, 142, 0.38)",
  red: "#F87171",
  redSoft: "rgba(248, 113, 113, 0.09)",
  redBorder: "rgba(248, 113, 113, 0.35)",
  redStrongBorder: "rgba(248, 113, 113, 0.52)",
  warn: "#F5A524",
  warnSoft: "rgba(245, 165, 36, 0.12)",
  blue: "#5B9CFF",
  black: "#090909",
  white: "#FFFFFF",
  overlay: "rgba(0, 0, 0, 0.68)",
};

const lightColors: AppColors = {
  stage: "#F3EFE7",
  stageRaised: "#FAF7F0",
  panel: "#EEE7DC",
  panelStrong: "#E5DCCD",
  surfaceActive: "#DCD2C3",
  border: "#C9BDAE",
  borderSoft: "#DED4C7",
  text: "#29241E",
  textMuted: "#625A50",
  textFaint: "#7D7266",
  amber: "#FFB300",
  amberPressed: "#D99500",
  amberText: "#945100",
  fire: "#FFB300",
  fireText: "#945100",
  amberSoft: "rgba(184, 106, 0, 0.10)",
  amberBorder: "rgba(166, 91, 0, 0.28)",
  amberStrongBorder: "rgba(166, 91, 0, 0.48)",
  green: "#137A47",
  greenSoft: "rgba(19, 122, 71, 0.10)",
  greenBorder: "rgba(19, 122, 71, 0.32)",
  red: "#B8323A",
  redSoft: "rgba(184, 50, 58, 0.08)",
  redBorder: "rgba(184, 50, 58, 0.30)",
  redStrongBorder: "rgba(184, 50, 58, 0.45)",
  warn: "#9A5B00",
  warnSoft: "rgba(154, 91, 0, 0.10)",
  blue: "#285CC4",
  black: "#17130D",
  white: "#FFFFFF",
  overlay: "rgba(41, 36, 30, 0.54)",
};

export interface AppTheme {
  colorScheme: "light" | "dark";
  colors: AppColors;
  statusBarStyle: "light" | "dark";
  preference: ThemePreference;
}

type ResolvedTheme = Omit<AppTheme, "preference">;

const darkTheme: ResolvedTheme = { colorScheme: "dark", colors: darkColors, statusBarStyle: "light" };
const lightTheme: ResolvedTheme = { colorScheme: "light", colors: lightColors, statusBarStyle: "dark" };

const lightSchemeQuery = "(prefers-color-scheme: light)";

function subscribeToWebColorScheme(onChange: () => void) {
  if (Platform.OS !== "web" || typeof window === "undefined") return () => undefined;
  const media = window.matchMedia(lightSchemeQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getWebColorScheme() {
  if (Platform.OS !== "web" || typeof window === "undefined") return "dark" as const;
  return window.matchMedia(lightSchemeQuery).matches ? "light" as const : "dark" as const;
}

function getServerColorScheme() {
  return "dark" as const;
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function emitThemePreferenceChange() {
  for (const listener of themePreferenceListeners) listener();
}

function subscribeToThemePreference(onChange: () => void) {
  themePreferenceListeners.add(onChange);
  if (Platform.OS !== "web" || typeof window === "undefined") {
    return () => themePreferenceListeners.delete(onChange);
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === themePreferenceStorageKey) onChange();
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    themePreferenceListeners.delete(onChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function getThemePreferenceSnapshot(): ThemePreference {
  if (Platform.OS !== "web" || typeof window === "undefined") return nativeThemePreference;
  try {
    const stored = window.localStorage.getItem(themePreferenceStorageKey);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function getServerThemePreference(): ThemePreference {
  return "system";
}

async function hydrateNativeThemePreference() {
  if (Platform.OS === "web") return;
  if (!nativeThemePreferenceHydration) {
    nativeThemePreferenceHydration = import("expo-secure-store")
      .then(async (SecureStore) => {
        const stored = await SecureStore.getItemAsync(themePreferenceStorageKey);
        const nextPreference = isThemePreference(stored) ? stored : "system";
        if (nextPreference !== nativeThemePreference) {
          nativeThemePreference = nextPreference;
          emitThemePreferenceChange();
        }
      })
      .catch(() => undefined);
  }
  await nativeThemePreferenceHydration;
}

export async function setAppThemePreference(preference: ThemePreference): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(themePreferenceStorageKey, preference);
    emitThemePreferenceChange();
    return;
  }

  nativeThemePreference = preference;
  emitThemePreferenceChange();
  const SecureStore = await import("expo-secure-store");
  await SecureStore.setItemAsync(themePreferenceStorageKey, preference);
}

export function useAppTheme(): AppTheme {
  const nativeColorScheme = useColorScheme();
  const webColorScheme = useSyncExternalStore(subscribeToWebColorScheme, getWebColorScheme, getServerColorScheme);
  const preference = useSyncExternalStore(subscribeToThemePreference, getThemePreferenceSnapshot, getServerThemePreference);
  useEffect(() => {
    void hydrateNativeThemePreference();
  }, []);
  const systemColorScheme = Platform.OS === "web" ? webColorScheme : nativeColorScheme;
  const colorScheme = preference === "system" ? systemColorScheme : preference;
  const resolvedTheme = colorScheme === "light" ? lightTheme : darkTheme;
  return useMemo(() => ({ ...resolvedTheme, preference }), [preference, resolvedTheme]);
}

export function createThemedStyles<T>(factory: (colors: AppColors) => T) {
  const lightStyles = factory(lightColors);
  const darkStyles = factory(darkColors);

  return function useThemedStyles(): T {
    return useAppTheme().colorScheme === "light" ? lightStyles : darkStyles;
  };
}

export const radii = {
  small: 10,
  medium: 14,
  large: 20,
  pill: 999,
} as const;

export const spacing = {
  xsmall: 6,
  small: 10,
  medium: 16,
  large: 24,
  xlarge: 32,
} as const;

export const fontFamily = Platform.select({
  ios: "System",
  android: "sans-serif",
  default: "System",
});
