/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import React, { ReactNode, useEffect } from 'react';
import { configClass, varsClass } from 'folds';
import {
  DarkTheme,
  LightTheme,
  ThemeContextProvider,
  ThemeKind,
  useActiveTheme,
  useSystemThemeKind,
} from '../hooks/useTheme';
import { useSetting } from '../state/hooks/settings';
import { ContainerColor } from '../styles/ContainerColor.css';

// The Custom theme's colours are CSS variables on <html>; remember which, to clear them on a change.
let appliedVars: string[] = [];
const applyThemeVars = (vars: Record<string, string> = {}) => {
  const { style } = document.documentElement;
  appliedVars.forEach((name) => style.removeProperty(name));
  Object.entries(vars).forEach(([name, value]) => style.setProperty(name, value));
  appliedVars = Object.keys(vars);
};

export const useUnauthThemeManager = () => {
  const systemThemeKind = useSystemThemeKind();

  useEffect(() => {
    document.documentElement.className = '';
    document.documentElement.classList.add(
      configClass,
      varsClass,
      ...ContainerColor({ variant: 'Background' }).split(' ')
    );
    applyThemeVars();
    if (systemThemeKind === ThemeKind.Dark) {
      document.documentElement.classList.add(...DarkTheme.classNames);
    }
    if (systemThemeKind === ThemeKind.Light) {
      document.documentElement.classList.add(...LightTheme.classNames);
    }
  }, [systemThemeKind]);
};

export function AuthRouteThemeManager({ children }: { children: ReactNode }) {
  const activeTheme = useActiveTheme();
  const [monochromeMode] = useSetting('monochromeMode');

  useEffect(() => {
    document.documentElement.className = '';
    document.documentElement.classList.add(
      configClass,
      varsClass,
      ...ContainerColor({ variant: 'Background' }).split(' ')
    );

    document.documentElement.classList.add(...activeTheme.classNames);
    applyThemeVars(activeTheme.vars);

    if (monochromeMode) {
      document.documentElement.style.filter = 'grayscale(1)';
    } else {
      document.documentElement.style.filter = '';
    }
  }, [activeTheme, monochromeMode]);

  return <ThemeContextProvider value={activeTheme}>{children}</ThemeContextProvider>;
}
