// A+ on port 3003 has its own canvas database. Keep the original 8011
// workspace as the default, and open an A+ project in its owning workspace.
export async function canvasPort(
  pagePort: string,
  project: string | null,
  fetchProjects: typeof fetch = fetch,
): Promise<string> {
  if (pagePort !== "3003" || !project) return "8011";
  try {
    const response = await fetchProjects("/oioi/api/projects", {cache: "no-store"});
    if (!response.ok) return "8011";
    const result: unknown = await response.json();
    if (!result || typeof result !== "object" || !("items" in result) || !Array.isArray(result.items)) {
      return "8011";
    }
    return result.items.some((item: unknown) =>
      !!item && typeof item === "object" && "id" in item && item.id === project,
    ) ? "8013" : "8011";
  } catch {
    return "8011";
  }
}
