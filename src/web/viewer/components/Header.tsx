import lorendocLogo from "../../branding/lorendoc-logo.svg?inline";
import type { ViewerThemePreference } from "../types";

interface HeaderProps {
  brand?: { title: string; logoHref?: string } | undefined;
  links?: { label: string; url: string }[] | undefined;
  resolvedTheme: "light" | "dark";
  onThemeChange: (theme: ViewerThemePreference) => void;
  onOpenSearch: () => void;
  onToggleNav: () => void;
  navOpen: boolean;
}

export function Header({
  brand,
  links,
  resolvedTheme,
  onThemeChange,
  onOpenSearch,
  onToggleNav,
  navOpen,
}: HeaderProps) {
  return (
    <header className="viewer-header">
      {brand ? (
        <div className="viewer-header-brand">
          <img
            className="viewer-site-logo"
            src={brand.logoHref ?? lorendocLogo}
            alt=""
          />
          <span>{brand.title}</span>
        </div>
      ) : null}
      <button
        type="button"
        className="viewer-nav-toggle"
        aria-label={navOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={navOpen}
        aria-controls="viewer-navigation"
        onClick={onToggleNav}
      >
        <span aria-hidden="true">{navOpen ? "✕" : "☰"}</span>
      </button>

      <div className="viewer-header-center">
        <button
          type="button"
          className="viewer-search-trigger"
          onClick={onOpenSearch}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6" />
            <path d="m15 15 4.5 4.5" />
          </svg>
          <span className="viewer-search-label">Search</span>
          <kbd className="viewer-search-kbd" aria-hidden="true">
            Ctrl K
          </kbd>
        </button>
      </div>

      <div className="viewer-header-end">
        {links?.length ? (
          <nav aria-label="Header links" className="viewer-site-links">
            {links.map((link, index) => (
              <a key={index} href={link.url}>
                {link.label}
              </a>
            ))}
          </nav>
        ) : null}
        <ThemeButtons
          resolvedTheme={resolvedTheme}
          onThemeChange={onThemeChange}
        />
      </div>
    </header>
  );
}

type ThemeButtonsProps = Pick<HeaderProps, "resolvedTheme" | "onThemeChange">;

function ThemeButtons({ resolvedTheme, onThemeChange }: ThemeButtonsProps) {
  return (
    <div
      className="viewer-theme-controls"
      role="group"
      aria-label="Color theme"
      data-resolved-theme={resolvedTheme}
    >
      <button
        type="button"
        className="viewer-theme-button"
        aria-label="Light theme"
        title="Light theme"
        aria-pressed={resolvedTheme === "light"}
        data-theme-value="light"
        onClick={() => {
          onThemeChange("light");
        }}
      >
        <SunIcon />
      </button>
      <button
        type="button"
        className="viewer-theme-button"
        aria-label="Dark theme"
        title="Dark theme"
        aria-pressed={resolvedTheme === "dark"}
        data-theme-value="dark"
        onClick={() => {
          onThemeChange("dark");
        }}
      >
        <MoonIcon />
      </button>
    </div>
  );
}

function SunIcon() {
  return (
    <svg
      className="viewer-sun"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M12 2.5v2.25M12 19.25V21.5M4.75 4.75l1.6 1.6M17.65 17.65l1.6 1.6M2.5 12h2.25M19.25 12H21.5M4.75 19.25l1.6-1.6M17.65 6.35l1.6-1.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      className="viewer-moon"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M19.5 13.2A7.5 7.5 0 0 1 10.8 4.5 7.75 7.75 0 1 0 19.5 13.2Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}
