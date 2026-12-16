import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/I18nProvider";
import { ApiValidationError } from "@/lib/api";
import Footer from "@/components/Footer/Footer";

const { subscribeNewsletter, showToast } = vi.hoisted(() => ({
  subscribeNewsletter: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  subscribeNewsletter,
}));
vi.mock("@/lib/toast", () => ({ showToast }));

function submit(lang: "fr" | "en", email: string) {
  render(
    <I18nProvider lang={lang}>
      <Footer />
    </I18nProvider>
  );
  const input = screen.getByPlaceholderText(lang === "fr" ? "Entrez votre adresse mail" : "Enter your email address");
  fireEvent.change(input, { target: { value: email } });
  fireEvent.submit(input.closest("form")!);
  return input as HTMLInputElement;
}

describe("Footer newsletter form", () => {
  beforeEach(() => {
    subscribeNewsletter.mockReset();
    showToast.mockReset();
  });

  test("subscribes the trimmed address, confirms and clears the field", async () => {
    subscribeNewsletter.mockResolvedValue(undefined);
    const input = submit("fr", "  jean@example.com ");

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Vous êtes inscrit(e) à la newsletter !", "success"));
    expect(subscribeNewsletter).toHaveBeenCalledWith("jean@example.com");
    expect(input.value).toBe("");
  });

  test("an address refused by the API shows the site's own French message, not Laravel's English one", async () => {
    subscribeNewsletter.mockRejectedValue(
      new ApiValidationError("The email field must be a valid email address.", { email: ["The email field must be a valid email address."] }, 422)
    );
    const input = submit("fr", "jean@exemple");

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Cette adresse email n'est pas valide.", "error"));
    expect(input.value).toBe("jean@exemple");
  });

  test("a lost connection shows the generic message instead of 'Failed to fetch'", async () => {
    subscribeNewsletter.mockRejectedValue(new ApiValidationError("Failed to fetch", {}, undefined));
    submit("fr", "jean@example.com");

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Une erreur est survenue. Réessayez.", "error"));
  });

  test("messages follow the page language", async () => {
    subscribeNewsletter.mockRejectedValue(new ApiValidationError("Too Many Attempts.", {}, 429));
    submit("en", "jean@example.com");

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Something went wrong. Please try again.", "error"));
  });
});
