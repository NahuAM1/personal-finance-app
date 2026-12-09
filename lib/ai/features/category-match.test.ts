import { describe, expect, it } from "vitest";
import { expenseCategories } from "@/public/constants";
import { matchCategory } from "./category-match";

// A category typed by a person or written by a model is the app's one, whatever its accents.

describe("matching a category", () => {
  it("ignores accents: Alimentacion is Alimentación", () => {
    expect(matchCategory("Alimentacion", ["Alimentación", "Otros"])).toBe("Alimentación");
  });

  it.each(["tecnologia", "TECNOLOGÍA", " Tecnologia ", "tecnología"])("answers Tecnología for %j", (said) => {
    expect(matchCategory(said, expenseCategories)).toBe("Tecnología");
  });

  it("answers nothing for a category that the list does not have", () => {
    expect(matchCategory("Cenas", expenseCategories)).toBeNull();
    expect(matchCategory("", expenseCategories)).toBeNull();
  });
});
