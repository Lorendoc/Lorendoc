import { useEffect, useId, useRef, useState } from "react";

import lorendocLogo from "../../branding/lorendoc-logo.svg?inline";
import type { ViewerThemePreference } from "../types";

interface HeaderProps {
  brand?: { title: string; logoHref?: string } | undefined;
  links?: { label: string; url: string }[] | undefined;
  theme: ViewerThemePreference;
  resolvedTheme: "light" | "dark";
  onThemeChange: (theme: ViewerThemePreference) => void;
  onOpenSearch: () => void;
  onToggleNav: () => void;
  navOpen: boolean;
}

export function Header({
  brand,
  links,
  theme,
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
          aria-label="Search documentation"
        >
          <span className="viewer-search-label">Search documentation...</span>
          <kbd className="viewer-search-kbd">Ctrl K</kbd>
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
        <ThemeMenu
          theme={theme}
          resolvedTheme={resolvedTheme}
          onThemeChange={onThemeChange}
        />
      </div>
    </header>
  );
}

interface ThemeMenuProps {
  theme: ViewerThemePreference;
  resolvedTheme: "light" | "dark";
  onThemeChange: (theme: ViewerThemePreference) => void;
}

function ThemeMenu({ theme, resolvedTheme, onThemeChange }: ThemeMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    function onPointerDown(event: MouseEvent): void {
      if (
        rootRef.current !== null &&
        !rootRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const options: Array<{ value: ViewerThemePreference; label: string }> = [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];

  return (
    <div className="viewer-theme-menu" ref={rootRef}>
      <button
        type="button"
        className="viewer-theme-button"
        data-resolved-theme={resolvedTheme}
        aria-label="Color theme"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          setOpen((current) => !current);
        }}
      >
        <MoonIcon />
        <SunIcon />
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="m3 4.5 3 3 3-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      </button>
      <ul
        id={menuId}
        className="viewer-theme-dropdown"
        role="menu"
        aria-label="Color theme"
        hidden={!open}
      >
        {options.map((option) => {
          const selected = option.value === theme;
          return (
            <li key={option.value} role="none">
              <button
                type="button"
                role="menuitemradio"
                className={`viewer-theme-option${selected ? " is-active" : ""}`}
                aria-checked={selected}
                data-theme-value={option.value}
                onClick={() => {
                  onThemeChange(option.value);
                  setOpen(false);
                }}
              >
                <span>{option.label}</span>
                <span className="viewer-theme-check" aria-hidden="true">
                  ✓
                </span>
              </button>
            </li>
          );
        })}
      </ul>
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
