import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setTheme, useTheme } from "@/lib/theme";

/** Switches between light and dark. Announced as a toggle button with its current state. */
export function ThemeToggle() {
  const theme = useTheme();
  const light = theme === "light";
  return (
    <Button
      variant="outline"
      aria-pressed={light}
      aria-label={light ? "Light theme on. Switch to dark theme" : "Dark theme on. Switch to light theme"}
      title={light ? "Switch to dark theme" : "Switch to light theme"}
      onClick={() => setTheme(light ? "dark" : "light")}
      className="px-2.5"
    >
      {light ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
    </Button>
  );
}
