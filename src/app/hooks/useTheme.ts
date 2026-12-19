/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import { lightTheme } from 'folds';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { onDarkFontWeight, onLightFontWeight } from '../../config.css';
import { butterTheme, darkTheme, silverTheme } from '../../colors.css';
import { useSetting } from '../state/hooks/settings';
import {
  CustomColors,
  DEFAULT_CUSTOM_COLORS,
  customThemeVars,
  isDarkBackground,
  isHexColor,
} from '../theme/customTheme';

export enum ThemeKind {
  Light = 'light',
  Dark = 'dark',
}

export type Theme = {
  id: string;
  kind: ThemeKind;
  classNames: string[];
  /** CSS variables set on the page on top of classNames (the Custom theme). */
  vars?: Record<string, string>;
};

export const LightTheme: Theme = {
  id: 'light-theme',
  kind: ThemeKind.Light,
  classNames: [lightTheme, onLightFontWeight, 'prism-light'],
};

export const SilverTheme: Theme = {
  id: 'silver-theme',
  kind: ThemeKind.Light,
  classNames: ['silver-theme', silverTheme, onLightFontWeight, 'prism-light'],
};
export const DarkTheme: Theme = {
  id: 'dark-theme',
  kind: ThemeKind.Dark,
  classNames: ['dark-theme', darkTheme, onDarkFontWeight, 'prism-dark'],
};
export const ButterTheme: Theme = {
  id: 'butter-theme',
  kind: ThemeKind.Dark,
  classNames: ['butter-theme', butterTheme, onDarkFontWeight, 'prism-dark'],
};

export const CUSTOM_THEME_ID = 'custom-theme';

export const useCustomColors = (): CustomColors => {
  const [stored] = useSetting('customColors');
  const background = isHexColor(stored?.background) ? stored.background : undefined;
  const accent = isHexColor(stored?.accent) ? stored.accent : undefined;
  return useMemo(
    () => (background && accent ? { background, accent } : DEFAULT_CUSTOM_COLORS),
    [background, accent]
  );
};

/** The user's own colours, on top of the built-in light or dark theme (for status colours, fonts). */
export const makeCustomTheme = (colors: CustomColors): Theme => {
  const dark = isDarkBackground(colors.background);
  const base = dark ? DarkTheme : LightTheme;
  return {
    id: CUSTOM_THEME_ID,
    kind: dark ? ThemeKind.Dark : ThemeKind.Light,
    classNames: [...base.classNames, 'custom-theme'],
    vars: customThemeVars(colors),
  };
};

export const useThemes = (): Theme[] => {
  const colors = useCustomColors();
  const themes: Theme[] = useMemo(
    () => [LightTheme, SilverTheme, DarkTheme, ButterTheme, makeCustomTheme(colors)],
    [colors]
  );

  return themes;
};

export const useThemeNames = (): Record<string, string> =>
  useMemo(
    () => ({
      [LightTheme.id]: 'Light',
      [SilverTheme.id]: 'Silver',
      [DarkTheme.id]: 'Dark',
      [ButterTheme.id]: 'Butter',
      [CUSTOM_THEME_ID]: 'Custom',
    }),
    []
  );

export const useSystemThemeKind = (): ThemeKind => {
  const darkModeQueryList = useMemo(() => window.matchMedia('(prefers-color-scheme: dark)'), []);
  const [themeKind, setThemeKind] = useState<ThemeKind>(
    darkModeQueryList.matches ? ThemeKind.Dark : ThemeKind.Light
  );

  useEffect(() => {
    const handleMediaQueryChange = () => {
      setThemeKind(darkModeQueryList.matches ? ThemeKind.Dark : ThemeKind.Light);
    };

    darkModeQueryList.addEventListener('change', handleMediaQueryChange);
    return () => {
      darkModeQueryList.removeEventListener('change', handleMediaQueryChange);
    };
  }, [darkModeQueryList, setThemeKind]);

  return themeKind;
};

export const useActiveTheme = (): Theme => {
  const systemThemeKind = useSystemThemeKind();
  const themes = useThemes();
  const [systemTheme] = useSetting('useSystemTheme');
  const [themeId] = useSetting('themeId');
  const [lightThemeId] = useSetting('lightThemeId');
  const [darkThemeId] = useSetting('darkThemeId');

  if (!systemTheme) {
    const selectedTheme = themes.find((theme) => theme.id === themeId) ?? LightTheme;

    return selectedTheme;
  }

  const selectedTheme =
    systemThemeKind === ThemeKind.Dark
      ? themes.find((theme) => theme.id === darkThemeId) ?? DarkTheme
      : themes.find((theme) => theme.id === lightThemeId) ?? LightTheme;

  return selectedTheme;
};

const ThemeContext = createContext<Theme | null>(null);
export const ThemeContextProvider = ThemeContext.Provider;

export const useTheme = (): Theme => {
  const theme = useContext(ThemeContext);
  if (!theme) {
    throw new Error('No theme provided!');
  }

  return theme;
};
