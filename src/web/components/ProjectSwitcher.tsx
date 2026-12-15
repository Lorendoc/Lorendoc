/* eslint-disable @typescript-eslint/unbound-method */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import type { ProjectRecord } from "../types";
import { sortProjects } from "../workspace/sortProjects";
import { ProjectIcon } from "./ProjectIcon";

interface ProjectSwitcherProps {
  projects: ProjectRecord[];
  activeSlug: string | null;
  onSelect(projectSlug: string): void;
  onCreateProject(): void;
  onImportProject(): void;
}

export function ProjectSwitcher({
  projects,
  activeSlug,
  onSelect,
  onCreateProject,
  onImportProject,
}: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const sortedProjects = useMemo(() => sortProjects(projects), [projects]);

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized.length === 0) {
      return sortedProjects;
    }

    return sortedProjects.filter(
      (project) =>
        project.title.toLowerCase().includes(normalized) ||
        project.slug.toLowerCase().includes(normalized),
    );
  }, [query, sortedProjects]);

  const highlightedIndex =
    filteredProjects.length === 0
      ? 0
      : Math.min(activeIndex, filteredProjects.length - 1);

  const activeProject =
    sortedProjects.find((project) => project.slug === activeSlug) ?? null;
  const triggerProject = activeProject ?? sortedProjects[0] ?? null;

  useEffect(() => {
    if (!open) {
      return;
    }

    searchRef.current?.focus();

    function onPointerDown(event: MouseEvent): void {
      if (
        rootRef.current !== null &&
        !rootRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function onKeyDown(event: globalThis.KeyboardEvent): void {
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

  function openMenu(): void {
    const matchedIndex = sortedProjects.findIndex(
      (project) => project.slug === activeSlug,
    );
    setQuery("");
    setActiveIndex(matchedIndex >= 0 ? matchedIndex : 0);
    setOpen(true);
  }

  function selectProject(projectSlug: string): void {
    setOpen(false);
    onSelect(projectSlug);
  }

  function handleListKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        filteredProjects.length === 0
          ? 0
          : (current + 1) % filteredProjects.length,
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        filteredProjects.length === 0
          ? 0
          : (current - 1 + filteredProjects.length) % filteredProjects.length,
      );
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const project = filteredProjects[highlightedIndex];
      if (project !== undefined) {
        selectProject(project.slug);
      }
    }
  }

  if (triggerProject === null) {
    return null;
  }

  return (
    <div className="project-switcher" ref={rootRef}>
      <button
        type="button"
        className="project-switcher-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
      >
        <ProjectIcon title={triggerProject.title} slug={triggerProject.slug} />
        <span className="project-switcher-title">
          {activeProject?.title ?? "Select project"}
        </span>
        <span className="project-switcher-chevron" aria-hidden="true">
          ▾
        </span>
      </button>

      {open ? (
        <div className="project-switcher-menu" role="presentation">
          {sortedProjects.length > 1 ? (
            <div className="project-switcher-search">
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder="Search projects..."
                aria-label="Search projects"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleListKeyDown}
              />
            </div>
          ) : null}

          <p className="project-switcher-section-label">Your projects</p>
          <ul
            id={listId}
            className="project-switcher-list"
            role="listbox"
            aria-label="Projects"
            onKeyDown={handleListKeyDown}
          >
            {filteredProjects.length === 0 ? (
              <li className="project-switcher-empty">No matching projects</li>
            ) : (
              filteredProjects.map((project, index) => {
                const isActive = project.slug === activeSlug;
                return (
                  <li key={project.slug} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      className={`project-switcher-item ${
                        index === highlightedIndex ? "is-highlighted" : ""
                      } ${isActive ? "is-active" : ""}`}
                      onMouseEnter={() => {
                        setActiveIndex(index);
                      }}
                      onClick={() => {
                        selectProject(project.slug);
                      }}
                    >
                      <ProjectIcon title={project.title} slug={project.slug} />
                      <span className="project-switcher-item-copy">
                        <strong>{project.title}</strong>
                        <span>{project.slug}</span>
                      </span>
                      {isActive ? (
                        <span
                          className="project-switcher-check"
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          <div className="project-switcher-footer">
            <button
              type="button"
              className="project-switcher-create"
              onClick={() => {
                setOpen(false);
                onCreateProject();
              }}
            >
              <span aria-hidden="true">+</span>
              Create project
            </button>
            <button
              type="button"
              className="project-switcher-create"
              onClick={() => {
                setOpen(false);
                onImportProject();
              }}
            >
              <span aria-hidden="true">↑</span>
              Import project
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
