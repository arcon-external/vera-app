import type { JSX } from "react";
import type { CompanyTheme } from "../company";
import { DEFAULT_THEME, THEME_FIELDS } from "../company";
import { ThemeColorField } from "./ThemeColorField";
import { Card, SectionHeading } from "./ui";

export function CompanyThemePanel(props: {
  section: "Quotation" | "Portal";
  theme: CompanyTheme;
  onChange: (key: keyof CompanyTheme, next: string) => void;
}): JSX.Element {
  const { section, theme, onChange } = props;
  return (
    <Card className="p-5">
      <SectionHeading title={`${section} colors`} />
      <div className="grid grid-cols-2 gap-3">
        {THEME_FIELDS.filter((field) => field.section === section).map((field) => (
          <ThemeColorField
            key={field.key}
            section={field.section}
            label={field.label}
            hint={field.hint}
            value={theme[field.key]}
            fallback={DEFAULT_THEME[field.key]}
            onChange={(next) => onChange(field.key, next)}
          />
        ))}
      </div>
    </Card>
  );
}
