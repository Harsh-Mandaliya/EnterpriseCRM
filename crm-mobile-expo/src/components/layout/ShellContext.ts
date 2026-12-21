import { createContext, useContext } from 'react';

export interface Shell {
  /** Width left for the page beside the sidebar; null outside the shell. */
  width: number | null;
  /** The sidebar is on screen, so pages need no menu of their own. */
  sidebar: boolean;
  /** A page of the menu: reached from there, so it needs no back button. */
  menuPage: boolean;
}

export const ShellContext = createContext<Shell>({ width: null, sidebar: false, menuPage: false });
export const useShell = () => useContext(ShellContext);
