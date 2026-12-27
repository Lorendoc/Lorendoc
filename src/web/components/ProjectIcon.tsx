import { useState } from "react";

import { assetFileUrl } from "../client/api";
import { projectAccentColor, projectInitials } from "../projectSlug";
import type { ProjectRecord } from "../types";

interface ProjectIconProps {
  project: ProjectRecord;
  size?: "sm" | "md";
}

export function ProjectIcon({ project, size = "sm" }: ProjectIconProps) {
  const { title, slug, appearance } = project;
  const [unavailableLogo, setUnavailableLogo] = useState<string>();
  const logoUrl = appearance?.logo
    ? assetFileUrl(slug, appearance.logo)
    : undefined;
  const className = `project-icon project-icon-${size}`;

  if (logoUrl !== undefined && logoUrl !== unavailableLogo) {
    return (
      <img
        className={className}
        src={logoUrl}
        alt=""
        onError={() => {
          setUnavailableLogo(logoUrl);
        }}
      />
    );
  }

  return (
    <span
      className={className}
      style={{ background: projectAccentColor(slug) }}
      aria-hidden="true"
    >
      {projectInitials(title)}
    </span>
  );
}
