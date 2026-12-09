// Categories as a person types them or a model writes them: "tecnologia" is "Tecnología".
// Only comparisons; what is saved is always the app's own spelling.

/** Without accents, capital letters nor surrounding spaces. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

/** The category of the list that was named, written as the app writes it; null when none is. */
export function matchCategory(said: string, categories: readonly string[]): string | null {
  const wanted = plain(said);
  if (wanted === "") return null;
  return categories.find((category) => plain(category) === wanted) ?? null;
}
