import { useEffect } from "react";
import { appKit, themeVariables } from "./appkit";

/** AppKit's window takes the colour of your tiles, like the rest of the page. */
export function useWindowColour(ink: string) {
  useEffect(() => appKit?.setThemeVariables({ ...themeVariables, "--apkt-accent": ink }), [ink]);
}
