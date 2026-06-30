"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type Theme = "light" | "dark";
type ThemeChoice = Theme | "system";

interface ThemeContextValue {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  resolvedTheme: Theme;
  systemTheme: Theme;
  forcedTheme?: Theme;
  themes: ThemeChoice[];
}

interface ThemeProviderProps {
  children: ReactNode;
  attribute?: string | string[];
  defaultTheme?: ThemeChoice;
  disableTransitionOnChange?: boolean;
  enableColorScheme?: boolean;
  enableSystem?: boolean;
  forcedTheme?: Theme;
  storageKey?: string;
}

const DEFAULT_STORAGE_KEY = "theme";
const THEME_CHOICES: ThemeChoice[] = ["light", "dark", "system"];
const DEFAULT_CONTEXT: ThemeContextValue = {
  theme: "system",
  setTheme: () => undefined,
  resolvedTheme: "light",
  systemTheme: "light",
  themes: THEME_CHOICES,
};

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function getSystemTheme(): Theme {
  if (typeof window === "undefined") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function normalizeTheme(value: string | null | undefined): ThemeChoice | null {
  return value === "light" || value === "dark" || value === "system"
    ? value
    : null;
}

function disableTransitionsTemporarily() {
  const style = document.createElement("style");
  style.appendChild(
    document.createTextNode("*,*::before,*::after{transition:none!important}"),
  );
  document.head.appendChild(style);
  window.getComputedStyle(document.body);
  setTimeout(() => {
    document.head.removeChild(style);
  }, 1);
}

function applyTheme({
  attribute,
  disableTransitionOnChange,
  enableColorScheme,
  resolvedTheme,
}: {
  attribute: string | string[];
  disableTransitionOnChange: boolean;
  enableColorScheme: boolean;
  resolvedTheme: Theme;
}) {
  if (typeof document === "undefined") {
    return;
  }

  if (disableTransitionOnChange) {
    disableTransitionsTemporarily();
  }

  const root = document.documentElement;
  for (const attr of Array.isArray(attribute) ? attribute : [attribute]) {
    if (attr === "class") {
      root.classList.remove("light", "dark");
      root.classList.add(resolvedTheme);
    } else {
      root.setAttribute(attr, resolvedTheme);
    }
  }

  if (enableColorScheme) {
    root.style.colorScheme = resolvedTheme;
  }
}

export function ThemeProvider({
  attribute = "data-theme",
  children,
  defaultTheme = "system",
  disableTransitionOnChange = false,
  enableColorScheme = true,
  enableSystem = true,
  forcedTheme,
  storageKey = DEFAULT_STORAGE_KEY,
}: ThemeProviderProps) {
  const pathname = usePathname();
  const routeForcedTheme =
    forcedTheme ?? (pathname === "/" ? "dark" : undefined);
  const normalizedDefaultTheme =
    defaultTheme === "system" && !enableSystem ? "light" : defaultTheme;
  const [theme, setThemeState] = useState<ThemeChoice>(normalizedDefaultTheme);
  const [systemTheme, setSystemTheme] = useState<Theme>(getSystemTheme);

  useEffect(() => {
    const storedTheme = normalizeTheme(localStorage.getItem(storageKey));
    if (storedTheme && (storedTheme !== "system" || enableSystem)) {
      setThemeState(storedTheme);
    }
  }, [enableSystem, storageKey]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = () => {
      setSystemTheme(media.matches ? "dark" : "light");
    };

    updateSystemTheme();
    media.addEventListener("change", updateSystemTheme);
    return () => {
      media.removeEventListener("change", updateSystemTheme);
    };
  }, []);

  const setTheme = useCallback(
    (nextTheme: ThemeChoice) => {
      const normalizedTheme = normalizeTheme(nextTheme);
      if (!normalizedTheme || (normalizedTheme === "system" && !enableSystem)) {
        return;
      }
      setThemeState(normalizedTheme);
      localStorage.setItem(storageKey, normalizedTheme);
    },
    [enableSystem, storageKey],
  );

  const resolvedTheme =
    routeForcedTheme ?? (theme === "system" ? systemTheme : theme);

  useEffect(() => {
    applyTheme({
      attribute,
      disableTransitionOnChange,
      enableColorScheme,
      resolvedTheme,
    });
  }, [attribute, disableTransitionOnChange, enableColorScheme, resolvedTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      forcedTheme: routeForcedTheme,
      resolvedTheme,
      setTheme,
      systemTheme,
      theme,
      themes: enableSystem ? THEME_CHOICES : ["light", "dark"],
    }),
    [
      enableSystem,
      resolvedTheme,
      routeForcedTheme,
      setTheme,
      systemTheme,
      theme,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext) ?? DEFAULT_CONTEXT;
}
