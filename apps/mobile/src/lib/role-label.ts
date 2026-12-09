/** Workspace role codes as people read them. Mirrors ROLE_DESCRIPTIONS in apps/web/src/lib/permissions.ts. */
const LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  td: "Technical Director",
  cd: "Creative Director",
  pd: "Production Director",
  pm: "Production Manager",
  tm: "Tech Manager",
  sm: "Stage Manager",
  stageManager: "Stage Manager",
  member: "Member",
};

export function roleLabel(role: string | null | undefined) {
  if (!role) return "";
  return LABELS[role] ?? role.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
