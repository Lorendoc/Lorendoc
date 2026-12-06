import { projectAccentColor, projectInitials } from "../projectSlug";

interface ProjectIconProps {
  title: string;
  slug: string;
  size?: "sm" | "md";
}

export function ProjectIcon({ title, slug, size = "sm" }: ProjectIconProps) {
  return (
    <span
      className={`project-icon project-icon-${size}`}
      style={{ background: projectAccentColor(slug) }}
      aria-hidden="true"
    >
      {projectInitials(title)}
    </span>
  );
}
